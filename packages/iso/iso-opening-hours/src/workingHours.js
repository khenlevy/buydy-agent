import { normalizeSession } from './calendar.js';
import {
  resolveSession,
  resolveSessionFromItem,
  resolveSessionFromSymbol,
} from './resolveSession.js';
import { getSessionStatus } from './sessionClock.js';
import { formatSessionRange, parseSessionTime } from './sessionTime.js';

/** Default cash-session hours when exchange metadata is missing. */
export const DEFAULT_WORKING_HOURS = Object.freeze({ open: 9, close: 16 });

/**
 * @typedef {{ open?: number, close?: number } | null | undefined} WorkingHoursInput
 * @typedef {{ open: number, close: number }} WorkingHours
 */

/**
 * @param {WorkingHoursInput} workingHours
 * @returns {WorkingHours}
 */
export function normalizeWorkingHours(workingHours) {
  return {
    open: workingHours?.open ?? DEFAULT_WORKING_HOURS.open,
    close: workingHours?.close ?? DEFAULT_WORKING_HOURS.close,
  };
}

/**
 * Compact display range from session or legacy whole-hour bounds.
 * @param {WorkingHoursInput | import('./sessionTypes.js').ExchangeSession | null | undefined} workingHours
 */
export function formatWorkingHoursRange(workingHours) {
  if (
    workingHours &&
    typeof workingHours === 'object' &&
    'timezone' in workingHours
  ) {
    const session = normalizeSession(
      /** @type {import('./sessionTypes.js').ExchangeSession} */ (workingHours),
    );
    return formatSessionRange(session.open, session.close);
  }
  const { open, close } = normalizeWorkingHours(
    /** @type {WorkingHoursInput} */ (workingHours),
  );
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(open)}:00–${pad(close)}:00`;
}

/**
 * Last segment of an IANA timezone — e.g. Europe/Brussels → Brussels
 * @param {string | null | undefined} iana
 */
export function shortTimezoneLabel(iana) {
  if (!iana || iana === '—') return '—';
  const parts = iana.split('/');
  return parts[parts.length - 1]?.replace(/_/g, ' ') || iana;
}

/**
 * Status for legacy `(timezone, workingHours)` call sites.
 * Prefer `getSessionStatus(resolveSession(...))` for new code.
 */
export function getMarketStatusFromLegacy(
  timezone,
  workingHours,
  at,
  extras = {},
) {
  const session = resolveSession({ timezone, workingHours, ...extras });
  return getSessionStatus(session, at);
}

/**
 * @param {import('./sessionTypes.js').MarketSessionInput | import('./sessionTypes.js').ExchangeSession} input
 * @param {Date} [at]
 */
export function getMarketSessionStatus(input, at = new Date()) {
  return getSessionStatus(resolveSession(input), at);
}

/**
 * @param {import('./sessionTypes.js').MarketSessionInput & Record<string, unknown>} item
 * @param {Date} [at]
 */
export function getItemMarketSessionStatus(item, at = new Date()) {
  return getSessionStatus(resolveSessionFromItem(item), at);
}

/**
 * @param {string} symbol EODHD symbol e.g. AAPL.US
 * @param {Date} [at]
 */
export function getSymbolSessionStatus(symbol, at = new Date()) {
  return getSessionStatus(resolveSessionFromSymbol(symbol), at);
}

export { parseSessionTime, formatSessionRange };
