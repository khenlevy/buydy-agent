// Per-day record of open-market buys, keyed by the America/Chicago calendar day.
import { upperText } from "../../shared/text.js";

/**
 * America/Chicago YYYY-MM-DD so the daily buy cap matches the trader clock.
 *
 * @param {Date} [now]
 */
export function openMarketBuyDayKey(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now instanceof Date ? now : new Date());
}

/**
 * Normalize persisted day state. Resets when the Chicago day rolls.
 *
 * @param {object|null|undefined} raw
 * @param {Date} [now]
 */
export function normalizeOpenMarketBuyDayState(raw, now = new Date()) {
  const day = openMarketBuyDayKey(now);
  const buys = Array.isArray(raw?.buys) ? raw.buys : [];
  if (String(raw?.day || "") !== day) {
    return { day, buys: [] };
  }
  return {
    day,
    buys: buys
      .map((row) => ({
        symbol: upperText(row?.symbol),
        exchange: upperText(row?.exchange),
        at: row?.at || null,
      }))
      .filter((row) => row.symbol && row.exchange),
  };
}

/**
 * Record a placed buy onto the day state.
 *
 * @param {{ day?: string, buys?: Array<object> }} dayState
 * @param {{ symbol: string, exchange: string, at?: string }} buy
 * @param {Date} [now]
 */
export function recordOpenMarketBuyDay(dayState, buy, now = new Date()) {
  const state = normalizeOpenMarketBuyDayState(dayState, now);
  const symbol = upperText(buy?.symbol);
  const exchange = upperText(buy?.exchange);
  if (!symbol || !exchange) return state;
  if (state.buys.some((row) => row.symbol === symbol)) return state;
  return {
    day: state.day,
    buys: [
      ...state.buys,
      {
        symbol,
        exchange,
        at: buy?.at || now.toISOString(),
      },
    ],
  };
}
