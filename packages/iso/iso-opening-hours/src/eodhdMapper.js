import {
  normalizeHolidayMap,
  normalizeSession,
  parseWorkingDaysCsv,
} from './calendar.js';
import { parseSessionTime } from './sessionTime.js';

/**
 * Map EODHD v2 `/v2/exchange-details/{code}` payload to ExchangeSession.
 * @param {unknown} raw
 */
export function mapEodhdV2ExchangeDetails(raw) {
  const root = /** @type {Record<string, unknown>} */ (
    raw && typeof raw === 'object' ? raw : {}
  );
  const data = /** @type {Record<string, unknown>} */ (
    root.data && typeof root.data === 'object' ? root.data : root
  );
  const tradingHours = /** @type {Record<string, string>} */ (
    data.TradingHours && typeof data.TradingHours === 'object'
      ? data.TradingHours
      : {}
  );

  const lunchBreak =
    tradingHours.LunchBreakStart && tradingHours.LunchBreakEnd
      ? {
          start: parseSessionTime(tradingHours.LunchBreakStart),
          end: parseSessionTime(tradingHours.LunchBreakEnd),
        }
      : null;

  return normalizeSession({
    timezone: String(data.Timezone ?? 'UTC'),
    open: parseSessionTime(tradingHours.Open ?? '09:30:00'),
    close: parseSessionTime(tradingHours.Close ?? '16:00:00'),
    workingDays: parseWorkingDaysCsv(tradingHours.WorkingDays),
    lunchBreak,
    holidays: mapEodhdV2Holidays(data.ExchangeHolidays),
  });
}

/**
 * Map EODHD v1 `/exchange-details/{code}` payload to ExchangeSession.
 * @param {unknown} raw
 */
export function mapEodhdV1ExchangeDetails(raw) {
  const data = /** @type {Record<string, unknown>} */ (
    raw && typeof raw === 'object' ? raw : {}
  );
  const tradingHours = /** @type {Record<string, string>} */ (
    data.TradingHours && typeof data.TradingHours === 'object'
      ? data.TradingHours
      : {}
  );

  return normalizeSession({
    timezone: String(data.Timezone ?? 'UTC'),
    open: parseSessionTime(tradingHours.Open ?? '09:30:00'),
    close: parseSessionTime(tradingHours.Close ?? '16:00:00'),
    workingDays: parseWorkingDaysCsv(tradingHours.WorkingDays),
    holidays: mapEodhdV1Holidays(data.ExchangeHolidays),
  });
}

/** @param {unknown} holidays */
export function mapEodhdV2Holidays(holidays) {
  if (!holidays || typeof holidays !== 'object') {
    return {};
  }
  /** @type {Record<string, unknown>} */
  const mapped = {};
  for (const [dateKey, value] of Object.entries(holidays)) {
    if (!value || typeof value !== 'object') continue;
    const entry = /** @type {Record<string, unknown>} */ (value);
    const typeRaw = String(
      entry.Type ?? entry.type ?? 'Official',
    ).toLowerCase();
    mapped[dateKey] = {
      type:
        typeRaw === 'earlyclose'
          ? 'earlyClose'
          : typeRaw === 'bank'
            ? 'bank'
            : 'official',
      name: typeof entry.Holiday === 'string' ? entry.Holiday : entry.name,
      close: entry.EarlyClose ?? entry.earlyClose,
    };
  }
  return normalizeHolidayMap(mapped);
}

/** @param {unknown} holidays */
export function mapEodhdV1Holidays(holidays) {
  if (!holidays || typeof holidays !== 'object') {
    return {};
  }
  /** @type {Record<string, unknown>} */
  const mapped = {};
  for (const value of Object.values(holidays)) {
    if (!value || typeof value !== 'object') continue;
    const entry = /** @type {Record<string, unknown>} */ (value);
    const dateKey = typeof entry.Date === 'string' ? entry.Date : null;
    if (!dateKey) continue;
    const typeRaw = String(
      entry.Type ?? entry.type ?? 'official',
    ).toLowerCase();
    mapped[dateKey] = {
      type:
        typeRaw === 'earlyclose'
          ? 'earlyClose'
          : typeRaw === 'bank'
            ? 'bank'
            : 'official',
      name: typeof entry.Holiday === 'string' ? entry.Holiday : entry.name,
      close: entry.EarlyClose ?? entry.earlyClose,
    };
  }
  return normalizeHolidayMap(mapped);
}

/**
 * @param {unknown} raw
 * @param {{ version?: 'v1' | 'v2' | 'auto' }} [options]
 */
export function mapEodhdExchangeDetails(raw, options = {}) {
  const version = options.version ?? 'auto';
  if (version === 'v2') {
    return mapEodhdV2ExchangeDetails(raw);
  }
  if (version === 'v1') {
    return mapEodhdV1ExchangeDetails(raw);
  }
  const root =
    raw && typeof raw === 'object'
      ? /** @type {Record<string, unknown>} */ (raw)
      : {};
  if (root.data) {
    return mapEodhdV2ExchangeDetails(raw);
  }
  return mapEodhdV1ExchangeDetails(raw);
}
