import logger from "@buydy/se-logger";
import {
  benchChallenger,
  benchForExchanges,
  isConfirmedSeat,
  keepBestOpportunities,
  loadSeatLiquidityBySymbol,
  mergeBench,
} from "@buydy/se-agent";
import { readBench, writeBench } from "../benchFile.js";
import { readPicks } from "../picksFile.js";
import { recordSlate } from "../researchSlate.js";
import { occupiedList, slateOptions } from "./cycleState.js";

function errorText(err) {
  return err?.message || String(err);
}

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

/**
 * Save near misses from a slate change: new ones join, names now seated or held leave.
 * A re-challenged name keeps its first bench date, so losing again does not extend its stay.
 *
 * @param {object} state cycle state
 * @param {object[]} benched `keepBestOpportunities(...).benched`
 * @param {{ board?: object[], challenged?: Map<string, object> }} [options]
 */
export function recordBenched(state, benched, options = {}) {
  const now = new Date();
  const challenged = options.challenged || new Map();
  const kept = readBench().filter((entry) => !challenged.has(upper(entry?.symbol)));
  const arriving = (benched || []).map((entry) => {
    const prior = challenged.get(upper(entry?.symbol));
    return prior?.benchedAt ? { ...entry, benchedAt: prior.benchedAt } : entry;
  });
  const merged = mergeBench(kept, arriving, {
    now,
    days: state.strategySettings?.benchDays,
    board: options.board || readPicks().opportunities,
    occupied: occupiedList(state),
  });
  return writeBench(merged);
}

/** Today's readings for `symbols` from markets_data. A failed read refreshes nothing. */
async function freshReadings(state, symbols) {
  if (!symbols.length || !state.marketDb) return {};
  try {
    return await loadSeatLiquidityBySymbol(state.marketDb, symbols);
  } catch (err) {
    logger.business("[app-agent-cron] bench-sprint-warn", {
      action: "benchSprint",
      reason: "readings_unread",
      symbols,
      error: errorText(err),
    });
    return {};
  }
}

const SPRINT_MEMORY_MS = 6 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
/** Sprint this close to the open when settings give no lead. Readings are freshest here. */
export const DEFAULT_SPRINT_LEAD_MINUTES = 15;
/** An open this far past is still sprinted (a restart right after the bell). */
const LATE_SPRINT_MS = 10 * MINUTE_MS;
/** Most names in one exchange's research pause when settings give no cap. */
export const DEFAULT_PREOPEN_FOCUS_NAMES = 8;
/** Bench names offered to one research pause. */
const BENCH_FOCUS_NAMES = 3;

function sprintLeadMs(state) {
  const n = Number(state?.strategySettings?.sprintLeadMinutes);
  return (Number.isFinite(n) && n > 0 ? n : DEFAULT_SPRINT_LEAD_MINUTES) * MINUTE_MS;
}

/** True from `leadMs` before the open until shortly after it. */
export function insideSprintWindow(entry, now, leadMs) {
  const opens = Date.parse(entry?.opensAt || "");
  if (!Number.isFinite(opens)) return false;
  const until = opens - now.getTime();
  return until <= leadMs && until >= -LATE_SPRINT_MS;
}
/** Prepared opens already sprinted in this process: `EXCHANGE:opensAt` -> time sprinted. */
const sprinted = new Map();

function sprintKey(entry) {
  const opens = Date.parse(entry?.opensAt || "");
  const at = Number.isFinite(opens) ? new Date(opens).toISOString() : "";
  return `${upper(entry?.exchange)}:${at}`;
}

/**
 * Exchanges of prepared opens inside the sprint window and not sprinted yet; marks them
 * sprinted. An open still further out than `leadMs` waits for a later step. Old marks are
 * forgotten.
 *
 * @param {Array<{ exchange?: string, opensAt?: string }>} entries
 * @param {Date} [now]
 * @param {number} [leadMs]
 */
export function claimUnsprintedExchanges(
  entries,
  now = new Date(),
  leadMs = DEFAULT_SPRINT_LEAD_MINUTES * MINUTE_MS
) {
  for (const [key, at] of sprinted) {
    if (now.getTime() - at > SPRINT_MEMORY_MS) sprinted.delete(key);
  }
  const out = [];
  for (const entry of entries || []) {
    const exchange = upper(entry?.exchange);
    if (!exchange || !insideSprintWindow(entry, now, leadMs)) continue;
    const key = sprintKey(entry);
    if (sprinted.has(key)) continue;
    sprinted.set(key, now.getTime());
    out.push(exchange);
  }
  return [...new Set(out)];
}

/**
 * The market-open sprint for the exchanges about to open. It does not walk the whole
 * universe: it refreshes the readings of the bank seats on those exchanges and lets each
 * bench name on them challenge the board again with today's readings. A bench name enters
 * only by winning its seat; nothing is bought here. Buys wait for the open and go strongest
 * bank seat first.
 *
 * @param {object} state cycle state (mutated: savedPicks, boardSymbols)
 * @returns {(preparedEntries: Array<{ exchange?: string, opensAt?: string }>) => Promise<{ challenged: string[], seated: string[], refreshed: string[] }>}
 */
export function createBenchSprint(state) {
  return async (preparedEntries) => {
    const exchanges = claimUnsprintedExchanges(preparedEntries, new Date(), sprintLeadMs(state));
    const empty = { challenged: [], seated: [], refreshed: [] };
    const wanted = [...new Set((exchanges || []).map(upper).filter(Boolean))];
    if (!wanted.length) return empty;
    const now = new Date();
    const board = readPicks().opportunities || [];
    const entries = benchForExchanges(readBench(), wanted, now);
    const bankOnExchange = benchForExchanges(
      board.map((row) => ({ symbol: row.symbol, row })),
      wanted,
      now
    ).map((entry) => upper(entry.symbol));
    const symbols = [
      ...new Set([...entries.map((entry) => upper(entry.symbol)), ...bankOnExchange]),
    ];
    if (!symbols.length) return empty;
    const readings = await freshReadings(state, symbols);
    const challengers = entries
      .map((entry) => benchChallenger(entry, readings[upper(entry.symbol)]))
      .filter(Boolean);
    const occupied = occupiedList(state);
    const slate = keepBestOpportunities(board, challengers, now.toISOString(), {
      ...slateOptions(state),
      heldSymbols: occupied,
      liquidityBySymbol: { ...(state.seatLiquidity || {}), ...readings },
      now,
    });
    const seatedSet = new Set(slate.opportunities.map((row) => upper(row.symbol)));
    const seated = challengers.map((row) => upper(row.symbol)).filter((sym) => seatedSet.has(sym));
    const recorded = recordSlate({ slate, occupied, allowEmpty: false });
    state.savedPicks = recorded.picks;
    state.boardSymbols = recorded.boardSymbols;
    state.seatLiquidity = { ...(state.seatLiquidity || {}), ...readings };
    recordBenched(state, slate.benched, {
      board: recorded.opportunities,
      challenged: new Map(entries.map((entry) => [upper(entry.symbol), entry])),
    });
    const result = {
      challenged: challengers.map((row) => upper(row.symbol)),
      seated,
      refreshed: bankOnExchange.filter((sym) => readings[sym]?.signs),
    };
    logger.business("[app-agent-cron] bench-sprint", {
      action: "benchSprint",
      reason: seated.length ? "bench_name_seated" : "no_bench_name_seated",
      exchanges: wanted,
      ...result,
      dropped: slate.dropped.map((row) => row.symbol),
    });
    return result;
  };
}

/** Symbols the research gate would refuse now (closed case still cooling down). */
async function coolingSymbols(store, symbols, now) {
  const out = new Set();
  if (!store || !symbols.length) return out;
  try {
    if (typeof store.cooldownMap === "function") {
      const blocked = await store.cooldownMap(now);
      for (const symbol of symbols) {
        const until = blocked?.get(symbol);
        if (until && new Date(until).getTime() > now.getTime()) out.add(symbol);
      }
    } else if (typeof store.closedSymbol === "function") {
      for (const symbol of symbols) {
        if (await store.closedSymbol(symbol, now)) out.add(symbol);
      }
    }
  } catch (err) {
    logger.business("[app-agent-cron] preopen-focus-warn", {
      action: "preopenFocus",
      reason: "cooldown_unread",
      error: errorText(err),
    });
  }
  return out;
}

/**
 * The research pause list for each exchange inside its sprint window: first the exchange's
 * provisional bank seats (research must qualify them before they can be bought), then its top
 * bench names, then the new heatmap names prepared for that open. Names still cooling down,
 * held or working are left out; at most `preopenFocusNames` per exchange. Opens outside the
 * window keep their prepared list.
 *
 * @param {object} state cycle state
 * @param {{ researchStore?: object }} [deps]
 * @returns {(entries: object[]) => Promise<object[]>}
 */
export function createPreopenFocus(state, deps = {}) {
  return async (entries) => {
    const list = Array.isArray(entries) ? entries : [];
    const now = new Date();
    const leadMs = sprintLeadMs(state);
    if (!list.some((entry) => insideSprintWindow(entry, now, leadMs))) return list;
    const capRaw = Number(state?.strategySettings?.preopenFocusNames);
    const cap =
      Number.isFinite(capRaw) && capRaw >= 1 ? Math.trunc(capRaw) : DEFAULT_PREOPEN_FOCUS_NAMES;
    const board = readPicks().opportunities || [];
    const seated = new Set(board.map((row) => upper(row?.symbol)));
    const occupied = new Set(occupiedList(state).map(upper));
    const bench = readBench();
    const plans = list.map((entry) => {
      if (!insideSprintWindow(entry, now, leadMs)) return { entry, focus: null };
      const exchange = upper(entry.exchange);
      const provisional = benchForExchanges(
        board.filter((row) => !isConfirmedSeat(row)).map((row) => ({ symbol: row.symbol, row })),
        [exchange],
        now
      ).map((item) => upper(item.symbol));
      const benchNames = benchForExchanges(bench, [exchange], now)
        .map((item) => upper(item.symbol))
        .filter((symbol) => !seated.has(symbol))
        .slice(0, BENCH_FOCUS_NAMES);
      return { entry, focus: { provisional, bench: benchNames } };
    });
    const candidates = [
      ...new Set(
        plans.flatMap((plan) =>
          plan.focus
            ? [
                ...plan.focus.provisional,
                ...plan.focus.bench,
                ...(plan.entry.symbols || []).map(upper),
              ]
            : []
        )
      ),
    ];
    const cooling = await coolingSymbols(deps.researchStore, candidates, now);
    return plans.map(({ entry, focus }) => {
      if (!focus) return entry;
      const keep = (symbol) => symbol && !occupied.has(symbol) && !cooling.has(symbol);
      const symbols = [
        ...new Set([...focus.provisional, ...focus.bench, ...(entry.symbols || []).map(upper)]),
      ]
        .filter(keep)
        .slice(0, cap);
      return {
        ...entry,
        symbols,
        focus: {
          provisional: focus.provisional.filter(keep),
          bench: focus.bench.filter(keep),
        },
      };
    });
  };
}
