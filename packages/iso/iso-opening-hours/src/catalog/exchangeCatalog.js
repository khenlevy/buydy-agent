import {
  INTERNATIONAL_EXCHANGE_HOLIDAYS,
  INTERNATIONAL_HOLIDAYS_KNOWN_THROUGH,
  INTERNATIONAL_HOLIDAYS_KNOWN_THROUGH_BY_EXCHANGE,
} from './internationalHolidays.js';

/**
 * NYSE/NASDAQ holiday calendar (local America/New_York dates).
 * Source: exchange published calendars; aligned with EODHD v2 exchange-details shape.
 */
export const US_EXCHANGE_HOLIDAYS = Object.freeze({
  '2024-01-01': { type: 'official', name: "New Year's Day" },
  '2024-01-15': { type: 'official', name: 'Martin Luther King Jr. Day' },
  '2024-02-19': { type: 'official', name: "Presidents' Day" },
  '2024-03-29': { type: 'official', name: 'Good Friday' },
  '2024-05-27': { type: 'official', name: 'Memorial Day' },
  '2024-06-19': {
    type: 'official',
    name: 'Juneteenth National Independence Day',
  },
  '2024-07-03': {
    type: 'earlyClose',
    name: 'Day before Independence Day',
    close: { hour: 13, minute: 0 },
  },
  '2024-07-04': { type: 'official', name: 'Independence Day' },
  '2024-09-02': { type: 'official', name: 'Labor Day' },
  '2024-11-28': { type: 'official', name: 'Thanksgiving Day' },
  '2024-11-29': {
    type: 'earlyClose',
    name: 'Day after Thanksgiving',
    close: { hour: 13, minute: 0 },
  },
  '2024-12-24': {
    type: 'earlyClose',
    name: 'Christmas Eve',
    close: { hour: 13, minute: 0 },
  },
  '2024-12-25': { type: 'official', name: 'Christmas Day' },
  '2025-01-01': { type: 'official', name: "New Year's Day" },
  '2025-01-20': { type: 'official', name: 'Martin Luther King Jr. Day' },
  '2025-02-17': { type: 'official', name: "Presidents' Day" },
  '2025-04-18': { type: 'official', name: 'Good Friday' },
  '2025-05-26': { type: 'official', name: 'Memorial Day' },
  '2025-06-19': {
    type: 'official',
    name: 'Juneteenth National Independence Day',
  },
  '2025-07-03': {
    type: 'earlyClose',
    name: 'Day before Independence Day',
    close: { hour: 13, minute: 0 },
  },
  '2025-07-04': { type: 'official', name: 'Independence Day' },
  '2025-09-01': { type: 'official', name: 'Labor Day' },
  '2025-11-27': { type: 'official', name: 'Thanksgiving Day' },
  '2025-11-28': {
    type: 'earlyClose',
    name: 'Day after Thanksgiving',
    close: { hour: 13, minute: 0 },
  },
  '2025-12-24': {
    type: 'earlyClose',
    name: 'Christmas Eve',
    close: { hour: 13, minute: 0 },
  },
  '2025-12-25': { type: 'official', name: 'Christmas Day' },
  '2026-01-01': { type: 'official', name: "New Year's Day" },
  '2026-01-19': { type: 'official', name: 'Martin Luther King Jr. Day' },
  '2026-02-16': { type: 'official', name: "Presidents' Day" },
  '2026-04-03': { type: 'official', name: 'Good Friday' },
  '2026-05-25': { type: 'official', name: 'Memorial Day' },
  '2026-06-19': {
    type: 'official',
    name: 'Juneteenth National Independence Day',
  },
  '2026-07-03': { type: 'official', name: 'Independence Day (observed)' },
  '2026-09-07': { type: 'official', name: 'Labor Day' },
  '2026-11-26': { type: 'official', name: 'Thanksgiving Day' },
  '2026-11-27': {
    type: 'earlyClose',
    name: 'Day after Thanksgiving',
    close: { hour: 13, minute: 0 },
  },
  '2026-12-24': {
    type: 'earlyClose',
    name: 'Christmas Eve',
    close: { hour: 13, minute: 0 },
  },
  '2026-12-25': { type: 'official', name: 'Christmas Day' },
  // 2027 and 2028: NYSE Group press release of 2025-12-23 (ir.theice.com).
  '2027-01-01': { type: 'official', name: "New Year's Day" },
  '2027-01-18': { type: 'official', name: 'Martin Luther King Jr. Day' },
  '2027-02-15': { type: 'official', name: "Washington's Birthday" },
  '2027-03-26': { type: 'official', name: 'Good Friday' },
  '2027-05-31': { type: 'official', name: 'Memorial Day' },
  '2027-06-18': {
    type: 'official',
    name: 'Juneteenth National Independence Day (observed)',
  },
  '2027-07-05': { type: 'official', name: 'Independence Day (observed)' },
  '2027-09-06': { type: 'official', name: 'Labor Day' },
  '2027-11-25': { type: 'official', name: 'Thanksgiving Day' },
  '2027-11-26': {
    type: 'earlyClose',
    name: 'Day after Thanksgiving',
    close: { hour: 13, minute: 0 },
  },
  '2027-12-24': { type: 'official', name: 'Christmas Day (observed)' },
  // 2028-01-01 is a Saturday and is not observed (NYSE stays open Friday 2027-12-31).
  '2028-01-17': { type: 'official', name: 'Martin Luther King Jr. Day' },
  '2028-02-21': { type: 'official', name: "Washington's Birthday" },
  '2028-04-14': { type: 'official', name: 'Good Friday' },
  '2028-05-29': { type: 'official', name: 'Memorial Day' },
  '2028-06-19': {
    type: 'official',
    name: 'Juneteenth National Independence Day',
  },
  '2028-07-03': {
    type: 'earlyClose',
    name: 'Day before Independence Day',
    close: { hour: 13, minute: 0 },
  },
  '2028-07-04': { type: 'official', name: 'Independence Day' },
  '2028-09-04': { type: 'official', name: 'Labor Day' },
  '2028-11-23': { type: 'official', name: 'Thanksgiving Day' },
  '2028-11-24': {
    type: 'earlyClose',
    name: 'Day after Thanksgiving',
    close: { hour: 13, minute: 0 },
  },
  '2028-12-25': { type: 'official', name: 'Christmas Day' },
});

/** Bundled holiday calendars keyed by EODHD-style exchange code. */
export const BUNDLED_EXCHANGE_HOLIDAYS = Object.freeze({
  ...INTERNATIONAL_EXCHANGE_HOLIDAYS,
  US: US_EXCHANGE_HOLIDAYS,
  INDX: US_EXCHANGE_HOLIDAYS,
});

/**
 * Precise cash-session overrides for index markets (EODHD v2 verified hours).
 * Keys: marketCode or exchangeCode (case-insensitive).
 */
export const INDEX_MARKET_SESSION_OVERRIDES = Object.freeze({
  US: {
    open: { hour: 9, minute: 30 },
    close: { hour: 16, minute: 0 },
  },
  INDX: {
    open: { hour: 9, minute: 30 },
    close: { hour: 16, minute: 0 },
  },
  XHKG: {
    open: { hour: 9, minute: 30 },
    close: { hour: 16, minute: 0 },
    lunchBreak: {
      start: { hour: 12, minute: 0 },
      end: { hour: 13, minute: 0 },
    },
  },
  HK: {
    open: { hour: 9, minute: 30 },
    close: { hour: 16, minute: 0 },
    lunchBreak: {
      start: { hour: 12, minute: 0 },
      end: { hour: 13, minute: 0 },
    },
  },
  XTKS: {
    open: { hour: 9, minute: 0 },
    close: { hour: 15, minute: 0 },
    lunchBreak: {
      start: { hour: 11, minute: 30 },
      end: { hour: 12, minute: 30 },
    },
  },
  TSE: {
    open: { hour: 9, minute: 0 },
    close: { hour: 15, minute: 0 },
    lunchBreak: {
      start: { hour: 11, minute: 30 },
      end: { hour: 12, minute: 30 },
    },
  },
});

/**
 * @param {string | null | undefined} code
 */
export function lookupSessionOverride(code) {
  if (!code) return null;
  const key = String(code).trim();
  const upper = key.toUpperCase();
  return (
    INDEX_MARKET_SESSION_OVERRIDES[key] ??
    INDEX_MARKET_SESSION_OVERRIDES[upper] ??
    null
  );
}

/**
 * @param {string | null | undefined} exchangeCode
 */
export function lookupBundledHolidays(exchangeCode) {
  if (!exchangeCode) return null;
  const key = String(exchangeCode).trim().toUpperCase();
  return (
    BUNDLED_EXCHANGE_HOLIDAYS[key] ??
    BUNDLED_EXCHANGE_HOLIDAYS[exchangeCode] ??
    null
  );
}

/** The US calendar above runs through 2028. */
const US_HOLIDAYS_KNOWN_THROUGH = '2028-12-31';

/**
 * Last local date the bundled holiday calendar of an exchange is complete through, or null when
 * no calendar is bundled for it.
 *
 * @param {string | null | undefined} exchangeCode
 * @returns {string | null}
 */
export function holidayCalendarKnownThrough(exchangeCode) {
  const key = String(exchangeCode || '')
    .trim()
    .toUpperCase();
  if (!lookupBundledHolidays(key)) return null;
  if (key === 'US' || key === 'INDX') return US_HOLIDAYS_KNOWN_THROUGH;
  return (
    INTERNATIONAL_HOLIDAYS_KNOWN_THROUGH_BY_EXCHANGE[key] ??
    INTERNATIONAL_HOLIDAYS_KNOWN_THROUGH
  );
}
