/**
 * Price-shock rules: which stored names are worth a live quote, and when one live price promotes
 * a name. Pure. The stocks API filters the watchlist with the same bar (`shockWatch.js`); the agent
 * judges each live price with `evaluateLiveShock`.
 */
import { finiteReading as finite } from "../shared/numbers.js";

/** Near-bar names are watched from this stored DCF upside. Promotion still needs 50%. */
export const NEAR_BAR_MIN_UPSIDE = 0.3;
export const PROMOTE_MIN_LIVE_UPSIDE = 0.5;
export const PROMOTE_MAX_ATR_SHOCK = -2.5;

const CASH_KEYS = ["cashRoe", "cfoToNetIncome", "fcfConversion"];

function cashClears(input) {
  return CASH_KEYS.every((key) => {
    const value = finite(input?.[key]);
    return value != null && value > 0;
  });
}

/**
 * A name worth one live quote: high DCF quality, positive cash ratios, stored upside at least 30%.
 *
 * @param {{ quality?: unknown, storedUpside?: unknown, cashRoe?: unknown, cfoToNetIncome?: unknown, fcfConversion?: unknown }} input
 */
export function passesNearBarWatch(input = {}) {
  const upside = finite(input.storedUpside);
  return (
    String(input.quality || "").toUpperCase() === "HIGH" &&
    upside != null &&
    upside >= NEAR_BAR_MIN_UPSIDE &&
    cashClears(input)
  );
}

/**
 * Re-price one stored DCF from a single live price. No bar series.
 * Previous close is the price implied by the stored fair value and stored upside.
 * Null when fair value, stored upside, live price, or ATR cannot support the ratios.
 *
 * @param {{
 *   fairValue?: unknown,
 *   storedUpside?: unknown,
 *   livePrice?: unknown,
 *   atr14?: unknown,
 *   quality?: unknown,
 *   cashRoe?: unknown,
 *   cfoToNetIncome?: unknown,
 *   fcfConversion?: unknown,
 * }} input
 */
export function evaluateLiveShock(input = {}) {
  const fairValue = finite(input.fairValue);
  const storedUpside = finite(input.storedUpside);
  const livePrice = finite(input.livePrice);
  const atr14 = finite(input.atr14);
  if (
    fairValue == null ||
    fairValue <= 0 ||
    storedUpside == null ||
    storedUpside <= -1 ||
    livePrice == null ||
    livePrice <= 0 ||
    atr14 == null ||
    atr14 <= 0
  ) {
    return null;
  }

  const prevClose = fairValue / (1 + storedUpside);
  if (!Number.isFinite(prevClose) || prevClose <= 0) return null;
  const dailyReturn = (livePrice - prevClose) / prevClose;
  const dailyAtrShock = dailyReturn / (atr14 / prevClose);
  const liveDcfUpside = (fairValue - livePrice) / livePrice;
  if (
    !Number.isFinite(dailyReturn) ||
    !Number.isFinite(dailyAtrShock) ||
    !Number.isFinite(liveDcfUpside)
  ) {
    return null;
  }

  const promote =
    String(input.quality || "").toUpperCase() === "HIGH" &&
    cashClears(input) &&
    dailyAtrShock <= PROMOTE_MAX_ATR_SHOCK &&
    liveDcfUpside >= PROMOTE_MIN_LIVE_UPSIDE;

  return {
    prevClose,
    dailyReturn,
    dailyAtrShock,
    liveDcfUpside,
    promote,
    priorityOverride: promote ? 1 : null,
  };
}
