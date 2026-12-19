import { normalizeHolidayMap, normalizeSession } from './calendar.js';
import {
  lookupBundledHolidays,
  lookupSessionOverride,
} from './catalog/exchangeCatalog.js';
import { lookupStockExchangeSession } from './catalog/stockExchangeSessions.js';
import {
  DEFAULT_LEGACY_CLOSE_HOUR,
  DEFAULT_LEGACY_OPEN_HOUR,
} from './sessionTypes.js';
import { legacyHourToSessionTime } from './sessionTime.js';

/** @typedef {import('./sessionTypes.js').ExchangeSession} ExchangeSession */
/** @typedef {import('./sessionTypes.js').MarketSessionInput} MarketSessionInput */

const sessionBySymbolSuffix = new Map();

/**
 * Build a full session from legacy `{ open, close }` whole-hour metadata.
 * @param {string} timezone
 * @param {{ open?: number, close?: number } | null | undefined} workingHours
 * @param {Partial<ExchangeSession>} [extras]
 */
export function legacyWorkingHoursToSession(
  timezone,
  workingHours,
  extras = {},
) {
  const openHour = workingHours?.open ?? DEFAULT_LEGACY_OPEN_HOUR;
  const closeHour = workingHours?.close ?? DEFAULT_LEGACY_CLOSE_HOUR;
  return normalizeSession({
    timezone,
    open: legacyHourToSessionTime(openHour),
    close: legacyHourToSessionTime(closeHour),
    ...extras,
  });
}

/**
 * Resolve any market payload shape into a normalized ExchangeSession.
 * Accepts explicit `session`, legacy `workingHours`, bundled holidays, and catalog overrides.
 *
 * @param {MarketSessionInput | ExchangeSession | null | undefined} input
 * @returns {ExchangeSession}
 */
export function resolveSession(input) {
  if (!input) {
    return normalizeSession({ timezone: 'UTC' });
  }

  if (input.open && input.timezone && !input.workingHours && !input.session) {
    return normalizeSession(/** @type {ExchangeSession} */ (input));
  }

  /** @type {MarketSessionInput} */
  const market = /** @type {MarketSessionInput} */ (input);

  if (market.session) {
    return normalizeSession({
      ...market.session,
      holidays: mergeHolidayMaps(
        lookupBundledHolidays(market.exchangeCode),
        lookupBundledHolidays(market.marketCode),
        market.session.holidays,
        market.holidays,
      ),
    });
  }

  const timezone = market.timezone ?? 'UTC';
  const override =
    lookupSessionOverride(market.exchangeCode) ??
    lookupSessionOverride(market.marketCode);

  const holidays = mergeHolidayMaps(
    lookupBundledHolidays(market.exchangeCode),
    lookupBundledHolidays(market.marketCode),
    market.holidays,
  );

  if (override) {
    return normalizeSession({
      timezone,
      open: override.open,
      close: override.close,
      lunchBreak: override.lunchBreak ?? null,
      workingDays: override.workingDays,
      weekdayClose: override.weekdayClose,
      holidays,
    });
  }

  return legacyWorkingHoursToSession(timezone, market.workingHours, {
    holidays,
  });
}

/**
 * @param {...(Record<string, import('./sessionTypes.js').HolidayEntry> | null | undefined)} maps
 */
export function mergeHolidayMaps(...maps) {
  /** @type {Record<string, import('./sessionTypes.js').HolidayEntry>} */
  const merged = {};
  for (const map of maps) {
    if (!map) continue;
    Object.assign(merged, normalizeHolidayMap(map));
  }
  return merged;
}

/**
 * Convenience for UI rows (indexes, heatmap rows, company headers).
 * @param {MarketSessionInput & Record<string, unknown>} item
 */
export function resolveSessionFromItem(item) {
  return resolveSession({
    timezone: item.timezone,
    workingHours: item.workingHours,
    session: item.session,
    exchangeCode: item.exchangeCode,
    marketCode: item.marketCode,
    holidays: item.holidays,
  });
}

/**
 * @param {string | null | undefined} symbol e.g. AAPL.US
 * @returns {string | null} exchange suffix
 */
export function parseExchangeFromSymbol(symbol) {
  if (!symbol || typeof symbol !== 'string') return null;
  const parts = symbol.trim().split('.');
  if (parts.length < 2) return null;
  return parts[parts.length - 1] || null;
}

/**
 * Resolve session for a stock symbol using the bundled exchange catalog.
 * @param {string | null | undefined} symbol
 */
export function resolveSessionFromSymbol(symbol) {
  const suffix = parseExchangeFromSymbol(symbol);
  const cacheKey = suffix ?? '';
  const cached = sessionBySymbolSuffix.get(cacheKey);
  if (cached) {
    return cached;
  }

  const catalog = lookupStockExchangeSession(suffix);
  if (catalog) {
    const session = resolveSession({
      timezone: catalog.timezone,
      exchangeCode: catalog.exchangeCode ?? suffix,
      session: catalog,
    });
    sessionBySymbolSuffix.set(cacheKey, session);
    return session;
  }
  const session = resolveSession({
    timezone: 'UTC',
    exchangeCode: suffix ?? undefined,
    workingHours: { open: 9, close: 16 },
  });
  sessionBySymbolSuffix.set(cacheKey, session);
  return session;
}
