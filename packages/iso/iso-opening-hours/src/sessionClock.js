import {
  getEffectiveCloseTime,
  isTradingDay,
  isWithinSessionMinutes,
  normalizeSession,
} from './calendar.js';
import { SESSION_STATUS } from './sessionTypes.js';
import { sessionTimeToMinutes } from './sessionTime.js';
import {
  formatClosesInMessage,
  formatOpensInMessage,
  getZonedDateParts,
  getZonedLocalDateKey,
  minutesOfDay,
  zonedDateTimeToDate,
} from './zonedTime.js';

/** @typedef {import('./sessionTypes.js').ExchangeSession} ExchangeSession */
/** @typedef {import('./sessionTypes.js').SessionStatus} SessionStatus */

/**
 * @param {ExchangeSession} session
 * @param {{ weekday: string, hour: number, minute: number }} parts
 * @param {string} dateKey
 */
export function isWithinTradingSession(session, parts, dateKey) {
  if (!isTradingDay(session, parts.weekday, dateKey)) {
    return false;
  }
  const closeTime = getEffectiveCloseTime(session, dateKey);
  const currentMinutes = minutesOfDay(parts.hour, parts.minute);
  return isWithinSessionMinutes(currentMinutes, session, closeTime);
}

/**
 * Minutes until the next regular or early-close session open.
 * @param {ExchangeSession} session
 * @param {Date} after
 */
export function minutesUntilNextSessionOpen(session, after) {
  const normalized = normalizeSession(session);
  const parts = getZonedDateParts(normalized.timezone, after);
  const dateKey = getZonedLocalDateKey(normalized.timezone, after);
  const currentMinutes = minutesOfDay(parts.hour, parts.minute);
  const openMinutes = sessionTimeToMinutes(normalized.open);

  if (
    isTradingDay(normalized, parts.weekday, dateKey) &&
    currentMinutes < openMinutes
  ) {
    return openMinutes - currentMinutes;
  }

  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const localDateUtc = Date.UTC(parts.year, parts.month - 1, parts.day);

  for (let dayOffset = 1; dayOffset <= 10; dayOffset += 1) {
    const localDay = new Date(localDateUtc + dayOffset * 24 * 60 * 60 * 1000);
    const year = localDay.getUTCFullYear();
    const month = localDay.getUTCMonth() + 1;
    const day = localDay.getUTCDate();
    const nextDateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const weekday = weekdayNames[localDay.getUTCDay()];

    if (!isTradingDay(normalized, weekday, nextDateKey)) {
      continue;
    }

    const nextOpen = zonedDateTimeToDate(normalized.timezone, {
      year,
      month,
      day,
      hour: normalized.open.hour,
      minute: normalized.open.minute,
    });
    return Math.max(
      0,
      Math.round((nextOpen.getTime() - after.getTime()) / 60_000),
    );
  }

  return 60;
}

/**
 * @param {ExchangeSession} session
 * @param {Date} at
 */
export function minutesUntilSessionClose(session, at) {
  const normalized = normalizeSession(session);
  const parts = getZonedDateParts(normalized.timezone, at);
  const dateKey = getZonedLocalDateKey(normalized.timezone, at);
  if (!isWithinTradingSession(normalized, parts, dateKey)) {
    return null;
  }
  const closeTime = getEffectiveCloseTime(normalized, dateKey);
  const currentMinutes = minutesOfDay(parts.hour, parts.minute);
  return sessionTimeToMinutes(closeTime) - currentMinutes;
}

/**
 * Full exchange session status (holidays, lunch, early close, DST).
 * @param {ExchangeSession} session
 * @param {Date} [at]
 * @returns {SessionStatus}
 */
export function getSessionStatus(session, at = new Date()) {
  try {
    const normalized = normalizeSession(session);
    const parts = getZonedDateParts(normalized.timezone, at);
    const dateKey = getZonedLocalDateKey(normalized.timezone, at);
    const holiday = normalized.holidays[dateKey] ?? null;

    if (holiday && (holiday.type === 'official' || holiday.type === 'bank')) {
      const minsUntilOpen = minutesUntilNextSessionOpen(normalized, at);
      return {
        isOpen: false,
        message: formatOpensInMessage(minsUntilOpen),
        reason: SESSION_STATUS.CLOSED,
        holidayName: holiday.name ?? null,
      };
    }

    if (isWithinTradingSession(normalized, parts, dateKey)) {
      const minsUntilClose = minutesUntilSessionClose(normalized, at);
      const reason =
        holiday?.type === 'earlyClose'
          ? SESSION_STATUS.EARLY_CLOSE
          : SESSION_STATUS.REGULAR;
      return {
        isOpen: true,
        message:
          minsUntilClose != null && minsUntilClose <= 60
            ? formatClosesInMessage(minsUntilClose)
            : null,
        reason,
        holidayName: holiday?.name ?? null,
      };
    }

    const minsUntilOpen = minutesUntilNextSessionOpen(normalized, at);
    return {
      isOpen: false,
      message: formatOpensInMessage(minsUntilOpen),
      reason: SESSION_STATUS.CLOSED,
      holidayName: holiday?.name ?? null,
    };
  } catch {
    return {
      isOpen: false,
      message: '--',
      reason: SESSION_STATUS.UNKNOWN,
      holidayName: null,
    };
  }
}

/** @param {ExchangeSession} session @param {Date} [at] */
export function isSessionOpen(session, at = new Date()) {
  return getSessionStatus(session, at).isOpen;
}
