import { finitePositive, finiteReading } from "../../shared/numbers.js";

/**
 * Forward edge: what one position is expected to earn over the next ~20 trading days.
 * The same score is used for a holding and for a bank candidate, so the two can be compared.
 *
 * edge = clamp(value pull + momentum drift - stagnation drag, -room to stop, +room to target)
 *
 * - Value pull: a slow drift toward the plan target (a quarter of the gap per year). Only the
 *   first 50% of room counts toward the pull, so valuation cannot dominate a 20-day score.
 * - Momentum drift: the 1- and 3-month trend, worth up to a quarter of a typical 20-day move.
 * - Stagnation drag: a holding that went nowhere for `stagnationTradingDays` loses a tenth of
 *   a typical 20-day move. It is not sold for it; it only scores lower.
 * - The target caps the gain (a name at its target has nothing left to earn) and the stop caps
 *   the loss.
 *
 * The weights are first guesses. Every component is returned so the shadow ledger can fit them
 * to real outcomes before any of this trades.
 */
export const FORWARD_HORIZON_DAYS = 20;
const TRADING_DAYS_PER_YEAR = 252;
const VALUE_PULL_PER_YEAR = 0.25;
const VALUE_PULL_ROOM_CAP = 0.5;
const MOMENTUM_SHARE_OF_MOVE = 0.25;
const STAGNANT_SHARE_OF_MOVE = 0.1;
const TREND_PARTS = Object.freeze([
  { key: "priceChange1M", weight: 0.6, scale: 0.1 },
  { key: "priceChange3M", weight: 0.4, scale: 0.2 },
]);

const DEFAULTS = Object.freeze({ stagnationTradingDays: 20, stagnationMaxGainPct: 2.5 });

function round(value, places = 2) {
  if (value == null || !Number.isFinite(value)) return null;
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/** Calendar days held as trading days (five of every seven). */
export function tradingDaysFromCalendar(days) {
  const n = finiteReading(days);
  return n == null ? null : Math.floor((Math.max(0, n) * 5) / 7);
}

/**
 * Trend from -1 (falling hard) to +1 (rising hard). Price changes are fractions (0.05 = 5%).
 * Null when neither reading exists.
 *
 * @param {{ priceChange1M?: number|null, priceChange3M?: number|null }} readings
 */
export function trendScore(readings = {}) {
  let sum = 0;
  let weight = 0;
  for (const part of TREND_PARTS) {
    const change = finiteReading(readings[part.key]);
    if (change == null) continue;
    sum += part.weight * Math.tanh(change / part.scale);
    weight += part.weight;
  }
  return weight > 0 ? clamp(sum / weight, -1, 1) : null;
}

/**
 * @param {{
 *   price?: number|null, stop?: number|null, target?: number|null, atr?: number|null,
 *   entryPrice?: number|null, daysHeld?: number|null,
 *   priceChange1M?: number|null, priceChange3M?: number|null,
 * }} readings USD price units; price changes as fractions (0.05 = 5%)
 * @param {{ stagnationTradingDays?: number, stagnationMaxGainPct?: number }} [settings]
 * @returns {{ edgePct: number|null, gap: string|null, [key: string]: unknown }}
 */
export function forwardEdge(readings = {}, settings = {}) {
  const price = finitePositive(readings.price);
  const stop = finitePositive(readings.stop);
  const target = finitePositive(readings.target);
  const atr = finitePositive(readings.atr);
  if (price == null) return { edgePct: null, gap: "no_price" };
  if (stop == null || stop >= price) return { edgePct: null, gap: "no_stop_below_price" };
  if (target == null) return { edgePct: null, gap: "no_target" };
  if (atr == null) return { edgePct: null, gap: "no_atr" };

  const stagnationDays = settings.stagnationTradingDays ?? DEFAULTS.stagnationTradingDays;
  const stagnationGain = settings.stagnationMaxGainPct ?? DEFAULTS.stagnationMaxGainPct;
  const room = Math.max(0, (target - price) / price);
  const risk = (price - stop) / price;
  const move = (atr / price) * Math.sqrt(FORWARD_HORIZON_DAYS);
  const trend = trendScore(readings);
  const entry = finitePositive(readings.entryPrice);
  const gainPct = entry != null ? (price / entry - 1) * 100 : null;
  const heldTradingDays = tradingDaysFromCalendar(readings.daysHeld);
  const stagnant =
    heldTradingDays != null &&
    heldTradingDays >= stagnationDays &&
    gainPct != null &&
    gainPct < stagnationGain;

  const pullRoom = Math.min(room, VALUE_PULL_ROOM_CAP);
  const valuePull = (VALUE_PULL_PER_YEAR * pullRoom * FORWARD_HORIZON_DAYS) / TRADING_DAYS_PER_YEAR;
  const momentum = (trend ?? 0) * MOMENTUM_SHARE_OF_MOVE * move;
  const drag = stagnant ? STAGNANT_SHARE_OF_MOVE * move : 0;
  const edge = clamp(valuePull + momentum - drag, -risk, room);

  return {
    edgePct: round(edge * 100),
    gap: null,
    roomPct: round(room * 100),
    riskPct: round(risk * 100),
    movePct: round(move * 100),
    valuePullPct: round(valuePull * 100),
    momentumPct: round(momentum * 100),
    dragPct: round(drag * 100),
    trend: round(trend, 3),
    gainPct: round(gainPct),
    heldTradingDays,
    stagnant,
    nearTarget: target - price <= atr,
  };
}
