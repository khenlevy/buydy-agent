// Pick today's open-market buys: one due name per exchange, soonest close first, under the daily cap.
import { exchangeCloseRanker } from "../../sessions/closeRank.js";
import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { upperText } from "../../shared/text.js";
import { normalizeOpenMarketBuyDayState } from "./buyDayState.js";
import { exchangeKey } from "./exchangeKey.js";
import { optionNow, positiveIntOr } from "./options.js";

/** Hard stop on new open-market buys in one Chicago calendar day. One name per exchange still applies. */
export const MAX_OPEN_MARKET_BUYS_PER_DAY = 12;

function itemSymbol(item) {
  return upperText(item?.symbol || item?.row?.symbol);
}

function bySoonestClose(due, now) {
  const rank = exchangeCloseRanker(now);
  const exchangeOf = (item) =>
    upperText(item?.session?.exchange || item?.exchange) ||
    upperText(symbolExchangeSession(itemSymbol(item), now).exchange);
  return [...(due || [])].sort((a, b) => rank(exchangeOf(a)) - rank(exchangeOf(b)));
}

/**
 * One due name per exchange, soonest close first, until the daily cap is full.
 *
 * @param {Array<{ symbol: string, row: object, session?: object }>} due
 * @param {{ day?: string, buys?: Array<{ symbol: string, exchange: string }> }} dayState
 * @param {{ now?: Date, maxPerDay?: number }} [options]
 */
export function selectOpenMarketBuysDue(due, dayState, options = {}) {
  const now = optionNow(options);
  const maxPerDay = positiveIntOr(options.maxPerDay, MAX_OPEN_MARKET_BUYS_PER_DAY);
  const state = normalizeOpenMarketBuyDayState(dayState, now);
  const exchangesBought = new Set(state.buys.map((row) => row.exchange).filter(Boolean));
  const remaining = Math.max(0, maxPerDay - state.buys.length);
  if (remaining <= 0) return [];

  const selected = [];
  const exchangesThisPass = new Set();
  for (const item of bySoonestClose(due, now)) {
    const symbol = itemSymbol(item);
    if (!symbol) continue;
    const session = item.session || symbolExchangeSession(symbol, now);
    const exchange = exchangeKey(session?.exchange || "");
    if (!exchange || exchange === "BYBIT") continue;
    if (exchangesBought.has(exchange) || exchangesThisPass.has(exchange)) continue;
    selected.push({ ...item, symbol, session, exchange });
    exchangesThisPass.add(exchange);
    if (selected.length >= remaining) break;
  }
  return selected;
}
