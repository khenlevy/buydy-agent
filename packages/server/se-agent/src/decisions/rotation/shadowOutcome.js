import { finitePositive } from "../../shared/numbers.js";

/** Trading days after a shadow decision at which its outcome is read. */
export const OUTCOME_HORIZONS = Object.freeze([10, 20]);

const DAY_MS = 24 * 60 * 60 * 1000;

/** `date` plus `n` weekdays (exchange holidays are ignored). */
export function addTradingDays(date, n) {
  const d = new Date(date instanceof Date ? date.getTime() : Date.parse(date));
  let left = n;
  while (left > 0) {
    d.setTime(d.getTime() + DAY_MS);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d;
}

/** Horizons whose date has passed and that have no outcome yet. */
export function dueHorizons(entry, now = new Date()) {
  return OUTCOME_HORIZONS.filter(
    (h) => entry?.outcomes?.[h] == null && addTradingDays(entry.at, h).getTime() <= now.getTime()
  );
}

/** Symbols whose price is needed to score `entry`. */
export function outcomeSymbols(entry) {
  return [entry.symbol, entry.other?.symbol].filter(Boolean);
}

function change(from, to) {
  const a = finitePositive(from);
  const b = finitePositive(to);
  return a != null && b != null ? b / a - 1 : null;
}

function pct(value) {
  return value == null ? null : Math.round(value * 10000) / 100;
}

/**
 * Outcome of one decision, in percent. Positive always means the shadow rule beat what the
 * agent did, except for `sell`, where it is the move after the agent's own sale (positive:
 * the name kept rising after it was sold).
 *
 * - `rotate`: return of the name bought minus the name sold, minus round-trip costs.
 * - `trail_hold`: return after the agent's profit sale, floored at the protective stop
 *   (the path between the two reads is unknown, so this is an estimate). `winner_kept` is the
 *   same for a holding the live rule kept and the old rule would have sold.
 * - `trail_sell`: the move the agent kept by holding, negated, minus one leg of costs.
 * - `sell`: the move after a real sale, for every exit reason.
 *
 * @param {object} entry ledger entry
 * @param {Record<string, number>} prices latest USD prices by symbol
 * @param {{ rotationCostPct?: number }} [settings]
 * @returns {number|null}
 */
export function scoreOutcome(entry, prices, settings = {}) {
  const cost = (Number(settings.rotationCostPct) || 0.8) / 100;
  const own = change(entry.price, prices[entry.symbol]);
  if (own == null) return null;
  if (entry.kind === "rotate") {
    const bought = change(entry.other?.price, prices[entry.other?.symbol]);
    return bought == null ? null : pct(bought - own - cost);
  }
  if (entry.kind === "trail_hold" || entry.kind === "winner_kept") {
    const floor = change(entry.price, entry.protectiveStop);
    return pct(floor != null ? Math.max(own, floor) : own);
  }
  if (entry.kind === "trail_sell") return pct(-own - cost / 2);
  if (entry.kind === "sell") return pct(own);
  return null;
}

function summarize(rows, horizon) {
  const values = rows.map((r) => r.outcomes?.[horizon]).filter((v) => Number.isFinite(v));
  if (!values.length) return { n: rows.length, scored: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const wins = values.filter((v) => v > 0).length;
  return {
    n: rows.length,
    scored: values.length,
    meanPct: Math.round(mean * 100) / 100,
    winRate: Math.round((wins / values.length) * 100) / 100,
  };
}

/**
 * Per kind (and per exit reason for real sells), per horizon: count, scored, mean outcome,
 * and the share of scored outcomes above zero.
 *
 * @param {object[]} entries
 */
export function summarizeShadow(entries = []) {
  const groups = new Map();
  for (const entry of entries) {
    const keys = [entry.kind];
    if (entry.kind === "sell") keys.push(`sell:${entry.reason || "unknown"}`);
    for (const key of keys) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
  }
  const out = {};
  for (const [key, rows] of [...groups.entries()].sort()) {
    out[key] = Object.fromEntries(OUTCOME_HORIZONS.map((h) => [`${h}d`, summarize(rows, h)]));
  }
  return out;
}
