import { getSessionStatus } from './sessionClock.js';
import { resolveSession } from './resolveSession.js';
import { formatOpensInMessage, getZonedDateParts } from './zonedTime.js';
import { normalizeWorkingHours } from './workingHours.js';
import {
  isWithinSessionLegacy,
  minutesUntilNextSessionOpenLegacy,
} from './zonedTime.js';

/**
 * Local wall-clock time in the exchange timezone (HH:mm, 24h).
 * @param {string} timezone IANA timezone
 * @param {Date} [at] instant to format (default: now)
 */
export function getLocalTime(timezone, at = new Date()) {
  try {
    return at.toLocaleTimeString('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--';
  }
}

/**
 * Exchange session open/closed status.
 *
 * Accepts:
 * - `(timezone, workingHours, at, extras)` legacy positional args
 * - `(marketInput, at)` when first arg is an object with timezone/workingHours/session
 *
 * @param {string | import('./sessionTypes.js').MarketSessionInput} timezoneOrInput
 * @param {{ open?: number, close?: number } | null | undefined | Date} [workingHoursOrAt]
 * @param {Date | Record<string, unknown>} [atOrExtras]
 * @param {Record<string, unknown>} [extras]
 * @returns {import('./sessionTypes.js').SessionStatus}
 */
export function getMarketStatus(
  timezoneOrInput,
  workingHoursOrAt,
  atOrExtras,
  extras,
) {
  try {
    if (timezoneOrInput && typeof timezoneOrInput === 'object') {
      const at =
        workingHoursOrAt instanceof Date ? workingHoursOrAt : new Date();
      return getSessionStatus(resolveSession(timezoneOrInput), at);
    }

    const timezone = String(timezoneOrInput);
    const workingHours =
      workingHoursOrAt instanceof Date
        ? undefined
        : /** @type {{ open?: number, close?: number } | null | undefined} */ (
            workingHoursOrAt
          );
    const at =
      workingHoursOrAt instanceof Date
        ? workingHoursOrAt
        : atOrExtras instanceof Date
          ? atOrExtras
          : new Date();
    const extraFields =
      atOrExtras instanceof Date
        ? extras
        : /** @type {Record<string, unknown>} */ (atOrExtras);

    return getSessionStatus(
      resolveSession({
        timezone,
        workingHours,
        exchangeCode:
          typeof extraFields?.exchangeCode === 'string'
            ? extraFields.exchangeCode
            : undefined,
        marketCode:
          typeof extraFields?.marketCode === 'string'
            ? extraFields.marketCode
            : undefined,
        holidays:
          extraFields?.holidays && typeof extraFields.holidays === 'object'
            ? /** @type {Record<string, import('./sessionTypes.js').HolidayEntry>} */ (
                extraFields.holidays
              )
            : undefined,
      }),
      at,
    );
  } catch {
    return {
      isOpen: false,
      message: '--',
      reason: 'unknown',
      holidayName: null,
    };
  }
}

/**
 * @param {string} timezone
 * @param {{ open?: number, close?: number } | null | undefined} workingHours
 * @param {Date} [at]
 * @param {Record<string, unknown>} [extras]
 */
export function isMarketOpen(timezone, workingHours, at = new Date(), extras) {
  return getMarketStatus(timezone, workingHours, at, extras).isOpen;
}

/** @deprecated Internal legacy path — use getSessionStatus(resolveSession(...)). */
export function getMarketStatusLegacyOnly(
  timezone,
  workingHours,
  at = new Date(),
) {
  const hours = normalizeWorkingHours(workingHours);
  const parts = getZonedDateParts(timezone, at);
  if (isWithinSessionLegacy(parts, hours)) {
    return { isOpen: true, message: null };
  }
  const minsUntilOpen = minutesUntilNextSessionOpenLegacy(
    timezone,
    hours.open,
    at,
  );
  return { isOpen: false, message: formatOpensInMessage(minsUntilOpen) };
}
