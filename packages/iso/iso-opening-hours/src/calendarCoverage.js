import { holidayCalendarKnownThrough } from './catalog/exchangeCatalog.js';
import { lookupStockExchangeSession } from './catalog/stockExchangeSessions.js';
import { parseExchangeFromSymbol } from './resolveSession.js';
import { getZonedLocalDateKey } from './zonedTime.js';

/**
 * Whether the holiday calendar of a symbol's exchange covers its local date at `at`.
 * `known: false` past the last listed date: a holiday there would read as a trading day.
 * `known: null` when no calendar is bundled for the exchange at all.
 *
 * @param {string} symbol
 * @param {Date} [at]
 * @returns {{ exchange: string | null, localDate: string | null, knownThrough: string | null, known: boolean | null }}
 */
export function holidayCalendarCoverage(symbol, at = new Date()) {
  const suffix = parseExchangeFromSymbol(symbol);
  const catalog = lookupStockExchangeSession(suffix);
  const exchange = catalog
    ? (catalog.exchangeCode ?? String(suffix).toUpperCase())
    : null;
  const knownThrough = exchange ? holidayCalendarKnownThrough(exchange) : null;
  if (!knownThrough) {
    return { exchange, localDate: null, knownThrough: null, known: null };
  }
  const localDate = getZonedLocalDateKey(catalog.timezone, at);
  return {
    exchange,
    localDate,
    knownThrough,
    known: localDate <= knownThrough,
  };
}
