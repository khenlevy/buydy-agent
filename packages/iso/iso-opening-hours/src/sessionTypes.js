/** @typedef {{ hour: number, minute: number }} SessionTime */

/** Mon=1 … Fri=5, Sat=6, Sun=0 (matches JS Date.getDay()). */
export const DEFAULT_WORKING_DAYS = Object.freeze([1, 2, 3, 4, 5]);

/** Legacy whole-hour default when only `{ open, close }` is provided. */
export const DEFAULT_LEGACY_OPEN_HOUR = 9;
export const DEFAULT_LEGACY_CLOSE_HOUR = 16;

/** @typedef {'official' | 'bank' | 'earlyClose'} HolidayType */

/**
 * @typedef {Object} HolidayEntry
 * @property {HolidayType} type
 * @property {string} [name]
 * @property {SessionTime} [close] early close time (earlyClose only)
 */

/**
 * @typedef {Object} ExchangeSession
 * @property {string} timezone IANA timezone
 * @property {SessionTime} open
 * @property {SessionTime} close
 * @property {number[]} workingDays
 * @property {{ start: SessionTime, end: SessionTime } | null} [lunchBreak]
 * @property {Record<number, SessionTime>} [weekdayClose] a regular shorter close by weekday (Sun=0)
 * @property {Record<string, HolidayEntry>} [holidays] local YYYY-MM-DD keys
 */

/**
 * @typedef {Object} MarketSessionInput
 * @property {string} [timezone]
 * @property {{ open?: number, close?: number } | null} [workingHours]
 * @property {ExchangeSession | null} [session]
 * @property {string} [exchangeCode]
 * @property {string} [marketCode]
 * @property {Record<string, HolidayEntry>} [holidays]
 */

/**
 * @typedef {Object} SessionStatus
 * @property {boolean} isOpen
 * @property {string | null} message
 * @property {'regular' | 'earlyClose' | 'closed' | 'unknown'} [reason]
 * @property {string | null} [holidayName]
 */

export const SESSION_STATUS = Object.freeze({
  REGULAR: 'regular',
  EARLY_CLOSE: 'earlyClose',
  CLOSED: 'closed',
  UNKNOWN: 'unknown',
});
