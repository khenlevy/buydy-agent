import { finitePositive, finiteReading } from "../../shared/numbers.js";
import { round4 } from "../../shared/rounding.js";
import { MAX_LIVE_PRICE_GAP } from "./exitPrice.js";
import { nextHighWater, trailLevel } from "../rotation/trailShadow.js";

/**
 * "Let winners run", for a stock in profit (owner decision, 2027-01-01):
 * - A sale only because the price rose toward our fair value is skipped, unless the fair value
 *   itself was cut.
 * - Once the peak gain reaches `trailActivatePct`, the stock is sold when the price falls
 *   `trailAtrMult` average daily ranges (ATR) from its peak. The width is 5 ranges (owner
 *   decision 2027-01-02): a replay of 505 past buys showed a 1.5 trail shaking most winners out
 *   early (11.4% per buy over six months against 15.4% at 5).
 *
 * At or below the average cost nothing changes. Runs only when `trailingExit` is `enforce`.
 */

/**
 * A lower fair value than this share of the entry one counts as cut. Fair values are kept in USD,
 * so a currency move shifts them a little with no change in the estimate.
 */
const FAIR_VALUE_CUT_BELOW = 0.95;

/** Fair value at entry: the stored one, else the entry price and entry upside it was bought on. */
function entryFairValue(thesisPayload) {
  const stored = finitePositive(thesisPayload.entryFairValue);
  if (stored != null) return stored;
  const entry = finitePositive(thesisPayload.entryPrice);
  const upside = finiteReading(thesisPayload.upsidePct);
  return entry != null && upside != null ? finitePositive(entry * (1 + upside)) : null;
}

/**
 * What the shares really cost on average, which a top-up changes, in USD. The thesis keeps the
 * first buy's price: it is used when the broker's average is missing, or so far from it that the
 * unit is in doubt (pence read as pounds).
 */
function costPerShare(position, entryPrice) {
  const entry = finitePositive(entryPrice);
  const average = finitePositive(position?.avgCostPrice ?? position?.avgPrice);
  if (entry == null || average == null) return entry;
  return Math.abs(average / entry - 1) <= MAX_LIVE_PRICE_GAP ? average : entry;
}

/**
 * Thesis prices are in the share units of the entry day; `splitFactor` turns them into today's.
 * The returned `save` fields are back in entry-day units, so a split is never applied twice.
 *
 * @param {{
 *   thesisPayload: object, position?: object, price?: number|null, entryPrice?: number|null, atr?: number|null,
 *   fairValue?: number|null, splitFactor?: number|null, now: Date,
 * }} input USD prices in today's share units, `thesisPayload` in entry-day units
 * @param {{ trailingExit?: string, trailActivatePct?: number, trailAtrMult?: number }} [settings]
 * @returns {{ cost: number, keepsWinner: boolean, trailHit: boolean, highWater: number|null,
 *   trailStop: number|null, save: object|null }|null} null when the rule is not enforced
 */
export function winnerRule(input, settings = {}) {
  if (settings?.trailingExit !== "enforce") return null;
  const payload = input.thesisPayload || {};
  const factor = finitePositive(input.splitFactor) ?? 1;
  const price = finitePositive(input.price);
  const entry = costPerShare(input.position, input.entryPrice);
  if (price == null || entry == null) return null;

  const storedHigh = finitePositive(payload.highWaterPrice);
  const priorHigh = storedHigh != null ? storedHigh * factor : null;
  const highWater = nextHighWater(priorHigh, price, entry);
  const level = trailLevel({ highWater, entry, atr: input.atr }, settings);
  const storedTrail = finitePositive(payload.trailingStop);
  // The trail never moves down, so a wider daily range cannot loosen it.
  const trailStop = level.armed
    ? finitePositive(Math.max(level.trailStop ?? 0, storedTrail != null ? storedTrail * factor : 0))
    : null;

  const inProfit = price > entry;
  const fairBefore = entryFairValue(payload);
  const fairNow = finitePositive(input.fairValue);
  const fairValueHeld =
    fairBefore != null && fairNow != null && fairNow >= fairBefore * factor * FAIR_VALUE_CUT_BELOW;

  const at = input.now.toISOString();
  const peak = round4(highWater / factor);
  const trail = trailStop != null ? round4(trailStop / factor) : null;
  const newPeak = storedHigh == null || peak > storedHigh;
  const moved = newPeak || (trail != null && (storedTrail == null || trail > storedTrail));
  return {
    cost: entry,
    keepsWinner: inProfit && fairValueHeld,
    trailHit: inProfit && trailStop != null && price <= trailStop,
    highWater,
    trailStop,
    save: moved
      ? {
          highWaterPrice: peak,
          highWaterAt: newPeak ? at : payload.highWaterAt,
          trailingActive: level.armed,
          trailingActivatedAt: level.armed ? payload.trailingActivatedAt || at : null,
          trailingStop: trail,
        }
      : null,
  };
}
