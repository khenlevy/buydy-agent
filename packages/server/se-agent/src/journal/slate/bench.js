// Bench: near misses the market-open sprint re-challenges. Quality decides every seat; the clock
// only decides when a bench name is looked at again (its own exchange's open).
import { companyExchange, exchangeKey } from "../../decisions/screenOpenMarketBuys/exchangeKey.js";
import { symbolOf, withFreshReadings } from "./slateRows.js";

/** Days a bench entry is kept when the caller passes none. */
export const DEFAULT_BENCH_DAYS = 5;
/** Most entries kept, newest first, so the file stays small. */
export const MAX_BENCH_ROWS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

function benchDays(options) {
  const n = Number(options?.days);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_BENCH_DAYS;
}

function benchedAtMs(entry) {
  const ms = Date.parse(entry?.benchedAt || "");
  return Number.isFinite(ms) ? ms : null;
}

function symbolSet(values) {
  return new Set(Array.from(values || [], symbolOf).filter(Boolean));
}

/**
 * Merge new near misses into the bench. Newest entry per symbol wins; expired entries,
 * names on the board, and held or working names leave.
 *
 * @param {object[]} bench current entries
 * @param {object[]} benched new entries from `keepBestOpportunities(...).benched`
 * @param {{ now?: Date, days?: number, board?: Iterable<object|string>, occupied?: Iterable<string> }} [options]
 */
export function mergeBench(bench = [], benched = [], options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const cutoff = now.getTime() - benchDays(options) * DAY_MS;
  const skip = new Set([...symbolSet(options.board), ...symbolSet(options.occupied)]);
  const bySymbol = new Map();
  for (const entry of [...(bench || []), ...(benched || [])]) {
    const symbol = symbolOf(entry?.symbol);
    const at = benchedAtMs(entry);
    if (!symbol || at == null || at < cutoff || skip.has(symbol) || !entry.row) continue;
    const prior = bySymbol.get(symbol);
    if (!prior || benchedAtMs(prior) <= at) bySymbol.set(symbol, { ...entry, symbol });
  }
  return [...bySymbol.values()]
    .sort((a, b) => benchedAtMs(b) - benchedAtMs(a))
    .slice(0, MAX_BENCH_ROWS);
}

/**
 * Bench entries listed on one of `exchanges`, smallest duel gap first (a missing gap last).
 *
 * @param {object[]} bench
 * @param {Iterable<string>} exchanges
 * @param {Date} [now]
 */
export function benchForExchanges(bench = [], exchanges = [], now = new Date()) {
  const wanted = new Set(Array.from(exchanges || [], exchangeKey).filter(Boolean));
  const gapRank = (entry) => {
    const gap = Number(entry?.gap);
    return Number.isFinite(gap) ? -gap : Number.POSITIVE_INFINITY;
  };
  return (bench || [])
    .filter((entry) => wanted.has(companyExchange(entry?.symbol, now)))
    .sort((a, b) => gapRank(a) - gapRank(b));
}

/**
 * A bench row ready to challenge again: the stored row with today's readings and without the
 * seat decision it carried, so it must win its seat again on a full board.
 *
 * @param {object} entry bench entry
 * @param {{ signs?: object, metricsAsOf?: string|null }|null} [readings]
 */
export function benchChallenger(entry, readings = null) {
  const row = entry?.row;
  if (!row?.symbol) return null;
  const {
    score: _score,
    reason: _reason,
    compared: _compared,
    duel: _duel,
    conviction: _conviction,
    ...rest
  } = row;
  return { ...withFreshReadings(rest, readings), status: "OPEN" };
}
