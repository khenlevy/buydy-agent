import { metricPolarityById, opportunityConviction } from "@buydy/se-agent-gateway";
import { clearsBuyQualityBar } from "../decisions/buyQualityBar.js";
import { caseToOpportunity } from "./slate/caseOpportunity.js";
import { rankPool } from "./slate/rankPool.js";
import {
  groupsDiffer,
  hasReadings,
  isPeerSignKey,
  isRemovedStatus,
  normalizeRow,
  opportunityType,
  symbolOf,
  upsideOf,
  withFreshReadings,
} from "./slate/slateRows.js";

export {
  confirmedSeatSymbols,
  isConfirmedSeat,
  POOL_SIZE,
  provisionalSeatSymbols,
  seatLimit,
} from "./slate/slateRows.js";
export { opportunityConviction };
export { formatOpportunityThesis } from "./slate/opportunityThesis.js";
export { caseToOpportunity, qualifiedOpportunity } from "./slate/caseOpportunity.js";
export { comparisonPrompt } from "./slate/comparisonPrompt.js";
export { compareSeatedQuality, weakestOf } from "./slate/rankPool.js";

/** Head-to-head wins against the pool on shared, comparable readings. */
function poolWins(row, signs, pool) {
  const polarity = metricPolarityById();
  let wins = 0;
  for (const other of pool) {
    if (!other || other.symbol === row.symbol) continue;
    const cross = groupsDiffer(row, other);
    const otherSigns = other.signs || {};
    for (const [id, mine] of Object.entries(signs)) {
      if (cross && !isPeerSignKey(id)) continue;
      const theirs = otherSigns[id];
      if (theirs == null || !polarity.has(id) || mine === theirs) continue;
      const higher = polarity.get(id) !== false;
      if (higher ? mine > theirs : mine < theirs) wins += 1;
    }
  }
  return wins;
}

/**
 * More stored catalog readings rank higher.
 * When two names share a metric id, the better one follows the catalog polarity
 * (higherIsBetter, already inverted for debt, cost, and valuation).
 * Cross-group raw comparisons are skipped so raw currency scales never distort rank.
 *
 * @param {object} row
 * @param {Array<object>} [pool]
 */
export function scoreOpportunity(row, pool = []) {
  const signs = row?.signs && typeof row.signs === "object" ? row.signs : {};
  let score = Object.keys(signs).length + poolWins(row, signs, pool);
  if (clearsBuyQualityBar(row)) score += 10;
  if (row?.dcfQuality === "HIGH") score += 2;
  const upside = upsideOf(row);
  if (upside != null && upside > 0) score += 1;
  if (row?.filing === "reachable") score += 1;
  return score;
}

/**
 * A lookup stamp replaces a missing liquidity stamp. An already stamped row keeps its own numbers
 * and takes the lookup's only where its own is blank: until 2026-12-16 the lookup read the wrong
 * level of the document and stamped blanks, which hid thin names from the liquidity gate.
 * For a seated row (`refreshSigns`) the lookup's current readings also replace its signs, and
 * a stock's valuation.
 */
function withLookup(row, bySymbol, refreshSigns = false) {
  const symbol = symbolOf(row);
  const stamp = bySymbol && symbol ? bySymbol[symbol] : null;
  if (!stamp) return row;
  const current = refreshSigns ? withFreshReadings(row, stamp) : row;
  const own = row?.liquidityStamped === true ? row : null;
  return {
    ...current,
    averageDailyDollarVolume20Usd:
      own?.averageDailyDollarVolume20Usd ?? stamp.averageDailyDollarVolume20Usd,
    marketCapUsd: own?.marketCapUsd ?? stamp.marketCapUsd,
    priceUsd: own?.priceUsd ?? stamp.priceUsd,
    liquidityStamped: true,
  };
}

/** Split normalized rows into stock and ETF pools; held names graduate out. */
function splitExisting(existing, held, nowIso, removed, bySymbol) {
  const pools = { stock: [], etf: [] };
  for (const row of existing) {
    const normalized = normalizeRow(withLookup(row, bySymbol, true), nowIso);
    if (!normalized) continue;
    if (held.has(normalized.symbol)) {
      removed.push({
        symbol: normalized.symbol,
        reason: "Graduated to open positions.",
      });
      continue;
    }
    pools[normalized.type].push(normalized);
  }
  return pools;
}

/** Split incoming rows by pool. Removal markers pass through as given; held names are skipped. */
function splitIncoming(incoming, held, nowIso, bySymbol) {
  const pools = { stock: [], etf: [] };
  for (const row of incoming) {
    const symbol = symbolOf(row);
    if (!symbol || held.has(symbol)) continue;
    if (isRemovedStatus(row)) {
      pools[opportunityType(row)].push(row);
      continue;
    }
    const normalized = normalizeRow(withLookup(row, bySymbol), nowIso);
    if (!normalized || !hasReadings(normalized)) continue;
    pools[normalized.type].push(normalized);
  }
  return pools;
}

/**
 * Keep the strongest stocks and ETFs (`options.seats`, else {@link POOL_SIZE} each).
 * Quality alone decides a seat: market hours and reading age never do. Against a full
 * board a name replaces the weakest seat only by winning the duel.
 * Displaced seats, narrow duel losers, and names cut below the last seat come back in
 * `benched` for the market-open sprint.
 * When `options.heldSymbols` is supplied, already-held portfolio positions graduate out of the
 * discovery slate so every seat stays available for new unheld opportunities.
 * With `options.buyBook`, names that cannot be bought today give up their seats too: on 2026-12-31
 * they held 17 of the 24 stock seats, and most newly qualified names were cut.
 *
 * @param {Array<object>} existing
 * @param {Array<object>} incoming
 * @param {string} [nowIso]
 * @param {{ heldSymbols?: Iterable<string>, now?: Date, seatUsd?: number|null, buyBook?: object, liquidityBySymbol?: Record<string, object>, seats?: { stock?: number, etf?: number }, benchMarginRounds?: number, minSharedRounds?: number }} [options]
 */
export function keepBestOpportunities(
  existing = [],
  incoming = [],
  nowIso = new Date().toISOString(),
  options = {}
) {
  const held = new Set(Array.from(options.heldSymbols || [], symbolOf).filter(Boolean));
  const removed = [];
  const bySymbol = options.liquidityBySymbol || null;
  const seated = splitExisting(existing, held, nowIso, removed, bySymbol);
  const arriving = splitIncoming(incoming, held, nowIso, bySymbol);
  const now = options.now instanceof Date ? options.now : new Date(nowIso);
  const benched = [];
  const shared = {
    now,
    seats: options.seats,
    seatUsd: options.seatUsd,
    buyBook: options.buyBook,
    minSharedRounds: options.minSharedRounds,
    benchMarginRounds: options.benchMarginRounds,
    benched,
  };
  const keptStocks = rankPool(seated.stock, arriving.stock, removed, {
    ...shared,
    pool: "stock",
  });
  const keptEtfs = rankPool(seated.etf, arriving.etf, removed, {
    ...shared,
    pool: "etf",
  });
  return {
    opportunities: [...keptStocks, ...keptEtfs],
    dropped: removed,
    benched,
  };
}

function unchangedSlate(current, incoming = null) {
  return {
    changed: false,
    opportunities: current,
    dropped: [],
    benched: [],
    incoming,
    allowEmpty: false,
  };
}

function changedSlate(current, incoming, held, nowIso, allowEmpty, options) {
  const slate = keepBestOpportunities(current, [incoming], nowIso, {
    heldSymbols: held,
    seatUsd: options.seatUsd,
    buyBook: options.buyBook,
    liquidityBySymbol: options.liquidityBySymbol,
    minSharedRounds: options.minSharedRounds,
    seats: options.seats,
    benchMarginRounds: options.benchMarginRounds,
    now: options.now,
  });
  return { changed: true, ...slate, incoming, allowEmpty };
}

function seatOnClose(caseDoc, current, held, nowIso, options) {
  const status = String(caseDoc.status || "").toUpperCase();
  const rejected = status === "REJECTED" || status === "ERROR";
  const incoming = caseToOpportunity(caseDoc);
  const deferredClears = status === "DEFERRED" && incoming && clearsBuyQualityBar(incoming);
  if (status !== "QUALIFIED" && !rejected && !deferredClears) {
    return unchangedSlate(current, incoming);
  }
  if (!incoming) return unchangedSlate(current, null);
  const symbol = String(caseDoc.symbol || "").toUpperCase();
  const listed = current.some((row) => String(row?.symbol || "").toUpperCase() === symbol);
  if (rejected && !listed) return unchangedSlate(current, incoming);
  const allowEmpty = incoming.status === "REJECTED" || held.length > 0;
  return changedSlate(current, incoming, held, nowIso, allowEmpty, options);
}

function seatOnOpen(caseDoc, current, held, nowIso, options) {
  const ops = new Set(caseDoc.completedOperations || []);
  if (!ops.has("deep_dive") && !ops.has("etf_briefing")) return unchangedSlate(current);
  const incoming = caseToOpportunity({ ...caseDoc, status: "OPEN" });
  if (!incoming || !clearsBuyQualityBar(incoming)) return unchangedSlate(current, incoming);
  return changedSlate(current, incoming, held, nowIso, held.length > 0, options);
}

/**
 * Whether a case may sit on the board, and the slate if it may.
 * `open` requires a finished deep dive or ETF briefing and a clearing buy bar.
 * `close` admits a qualified close, a deferred name that still clears, or a
 * rejection that is already seated.
 *
 * @param {object|null} caseDoc
 * @param {object[]} [existing]
 * @param {string[]} [occupied]
 * @param {{ mode?: 'open'|'close', nowIso?: string, now?: Date, seatUsd?: number|null, buyBook?: object, liquidityBySymbol?: Record<string, object>, seats?: { stock?: number, etf?: number }, benchMarginRounds?: number, minSharedRounds?: number }} [options]
 */
export function seatCase(caseDoc, existing = [], occupied = [], options = {}) {
  const held = Array.isArray(occupied) ? occupied : Array.from(occupied || []);
  const current = Array.isArray(existing) ? existing : [];
  if (!caseDoc) return unchangedSlate(current);
  const seat = options.mode === "close" ? seatOnClose : seatOnOpen;
  return seat(caseDoc, current, held, options.nowIso, options);
}
