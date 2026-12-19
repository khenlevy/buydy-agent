// Preopen timing: which markets open soon, and when the loop pauses the wide walk for one.
import {
  isInPrepPause,
  marketsInPrepWindow,
  PREP_PAUSE_MS,
  PREP_WINDOW_MS,
} from "../../sessions/marketTime.js";

/** Start the fast shortlist while the market is still this far from the open. */
export const PREOPEN_LEAD_MS = PREP_WINDOW_MS;
/** Switch the loop onto that shortlist this close to the open, then resume the wide walk. */
export const PREOPEN_PAUSE_MS = PREP_PAUSE_MS;

/**
 * Catalog markets that open within `leadMs`. Soonest open first. Skips 24/7 venues.
 *
 * @param {Date} [now]
 * @param {number} [leadMs]
 */
export function marketsOpeningWithin(now = new Date(), leadMs = PREOPEN_LEAD_MS) {
  return marketsInPrepWindow(now, leadMs);
}

/**
 * True while the loop should pause the wide walk and use this market's preset.
 * The window is {@link PREOPEN_PAUSE_MS} before the open through the same span after.
 *
 * @param {{ opensAt?: Date }} market
 * @param {Date} [now]
 */
export function marketInPreopenPause(market, now = new Date()) {
  return isInPrepPause(market, now);
}
