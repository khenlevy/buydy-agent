/**
 * Trading-day horizons shared by price change and P/E change.
 * One row is the only place a horizon's length and minimum history live.
 */

export const RETURN_LOOKBACK_BUFFER = 10;

/** Iteration order matches the historical price-change output order. */
export const RETURN_HORIZONS = Object.freeze([
  Object.freeze({ id: '1W', tradingDays: 5, minTradingDays: 4 }),
  Object.freeze({ id: '1M', tradingDays: 20, minTradingDays: 18 }),
  Object.freeze({ id: '10D', tradingDays: 10, minTradingDays: 8 }),
  Object.freeze({ id: '3M', tradingDays: 60, minTradingDays: 55 }),
  Object.freeze({ id: '6M', tradingDays: 120, minTradingDays: 110 }),
  Object.freeze({ id: '9M', tradingDays: 180, minTradingDays: 165 }),
  Object.freeze({ id: '1Y', tradingDays: 250, minTradingDays: 220 }),
]);

/**
 * Trailing session windows for price levels (period low, 52-week high).
 * A level window spans the full year of sessions (252), unlike the 250-session 1Y return offset.
 */
export const PRICE_LEVEL_WINDOWS = Object.freeze({
  '1W': Object.freeze({ tradingDays: 5, minTradingDays: 4 }),
  '1M': Object.freeze({ tradingDays: 20, minTradingDays: 18 }),
  '3M': Object.freeze({ tradingDays: 60, minTradingDays: 55 }),
  '6M': Object.freeze({ tradingDays: 120, minTradingDays: 110 }),
  '9M': Object.freeze({ tradingDays: 180, minTradingDays: 165 }),
  '1Y': Object.freeze({ tradingDays: 252, minTradingDays: 220 }),
  '5Y': Object.freeze({ tradingDays: 1260, minTradingDays: 1100 }),
});

/** Sessions per simple moving average. */
export const MOVING_AVERAGE_SESSIONS = Object.freeze({ MA50: 50, MA200: 200 });

/**
 * Bars required before a horizon is computed.
 * The series must cover both the lookback and the minimum sample, each plus the buffer.
 * @param {{ tradingDays: number, minTradingDays: number }} horizon
 * @param {number} [lookbackBuffer]
 */
export function requiredTradingDays(
  horizon,
  lookbackBuffer = RETURN_LOOKBACK_BUFFER,
) {
  const buffer = Number.isFinite(lookbackBuffer)
    ? lookbackBuffer
    : RETURN_LOOKBACK_BUFFER;
  return Math.max(
    horizon.minTradingDays + buffer,
    horizon.tradingDays + buffer,
  );
}
