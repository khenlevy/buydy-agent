import { finitePositive, finiteReading } from "../../shared/numbers.js";

/** Sell reasons that take profit on valuation, not on a broken business. */
export const PROFIT_EXIT_REASONS = Object.freeze([
  "take_profit_reached",
  "upside_below_maintenance_floor",
  "maintenance_upside_floor",
  "entry_edge_halved",
]);
const PROFIT_EXIT_SET = new Set(PROFIT_EXIT_REASONS);

const DEFAULTS = Object.freeze({ trailActivatePct: 12, trailAtrMult: 1.5 });

function round2(value) {
  return value == null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100;
}

/** The highest price seen since entry, starting from the entry price. */
export function nextHighWater(previous, price, entryPrice) {
  const values = [previous, price, entryPrice].map(finitePositive).filter((v) => v != null);
  return values.length ? Math.max(...values) : null;
}

/**
 * The trailing level under the highest price since entry. Armed once the peak gain reaches
 * `trailActivatePct`. The live rule (winnerRule.js) and the shadow check both read this.
 *
 * @param {{ highWater: number, entry: number, atr?: number|null }} input
 * @param {{ trailActivatePct?: number, trailAtrMult?: number }} [settings]
 */
export function trailLevel({ highWater, entry, atr }, settings = {}) {
  const activate = settings?.trailActivatePct ?? DEFAULTS.trailActivatePct;
  const mult = settings?.trailAtrMult ?? DEFAULTS.trailAtrMult;
  const range = finitePositive(atr);
  const peakGainPct = (highWater / entry - 1) * 100;
  const armed = peakGainPct >= activate;
  return {
    armed,
    peakGainPct,
    trailStop: armed && range != null ? highWater - mult * range : null,
  };
}

/**
 * What a trailing exit would do with this holding, next to what the agent did.
 *
 * - `would_hold`: the agent sells only on valuation-profit reasons while the trend is up and the
 *   price is above the protective level (the trail once armed, else the current stop).
 * - `would_sell`: the agent holds, the trail is armed, and the price is at or under it.
 * - `agree`, `trailing`, `not_armed`: no disagreement.
 *
 * Thesis breaks (DCF, cash quality, entry bar) and stop-loss sells are never second-guessed.
 *
 * @param {{
 *   action: string, reasons?: string[], price?: number|null, entryPrice?: number|null,
 *   stop?: number|null, atr?: number|null, highWater?: number|null, trend?: number|null,
 * }} input
 * @param {{ trailActivatePct?: number, trailAtrMult?: number }} [settings]
 */
export function trailShadow(input = {}, settings = {}) {
  const price = finitePositive(input.price);
  const entry = finitePositive(input.entryPrice);
  const atr = finitePositive(input.atr);
  const highWater = nextHighWater(input.highWater, price, entry);
  if (price == null || entry == null || atr == null || highWater == null) {
    return { verdict: "unknown" };
  }
  const { armed, peakGainPct, trailStop } = trailLevel({ highWater, entry, atr }, settings);
  const stop = finitePositive(input.stop);
  const protect = Math.max(trailStop ?? 0, stop ?? 0) || null;
  const base = {
    armed,
    highWater: round2(highWater),
    trailStop: round2(trailStop),
    protectiveStop: round2(protect),
    peakGainPct: round2(peakGainPct),
    gainPct: round2((price / entry - 1) * 100),
  };
  const trend = finiteReading(input.trend);
  if (input.action === "SELL") {
    const reasons = Array.isArray(input.reasons) ? input.reasons : [];
    const profitOnly = reasons.length > 0 && reasons.every((r) => PROFIT_EXIT_SET.has(r));
    const stillRising = trend != null && trend > 0;
    const above = protect != null && price > protect;
    if (profitOnly && price > entry && stillRising && above)
      return { verdict: "would_hold", ...base };
    return { verdict: "agree", ...base };
  }
  if (armed && price <= trailStop) return { verdict: "would_sell", ...base };
  return { verdict: armed ? "trailing" : "not_armed", ...base };
}
