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

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Local YYYY-MM-DD and short weekday of a UTC-midnight date `offsetDays` from `localDateUtc`. */
function localDayAt(localDateUtc, offsetDays) {
  const d = new Date(localDateUtc + offsetDays * DAY_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    year,
    month,
    day,
    dateKey: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    weekday: WEEKDAY_NAMES[d.getUTCDay()],
  };
}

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

  const localDateUtc = Date.UTC(parts.year, parts.month - 1, parts.day);

  for (let dayOffset = 1; dayOffset <= 10; dayOffset += 1) {
    const {
      year,
      month,
      day,
      dateKey: nextDateKey,
      weekday,
    } = localDayAt(localDateUtc, dayOffset);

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
 * The most recent session that had closed by `at`: its local date and the instant it closed.
 * Walks back over weekends and full-day holidays. Null when no session closed in two weeks.
 * @param {ExchangeSession} session
 * @param {Date} [at]
 * @returns {{ dateKey: string, closedAt: Date } | null}
 */
export function lastCompletedSession(session, at = new Date()) {
  const normalized = normalizeSession(session);
  const parts = getZonedDateParts(normalized.timezone, at);
  const localDateUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
  for (let dayOffset = 0; dayOffset <= 14; dayOffset += 1) {
    const { year, month, day, dateKey, weekday } = localDayAt(
      localDateUtc,
      -dayOffset,
    );
    if (!isTradingDay(normalized, weekday, dateKey)) continue;
    const close = getEffectiveCloseTime(normalized, dateKey);
    const closedAt = zonedDateTimeToDate(normalized.timezone, {
      year,
      month,
      day,
      hour: close.hour,
      minute: close.minute,
    });
    if (closedAt.getTime() <= at.getTime()) return { dateKey, closedAt };
  }
  return null;
}

/**
 * The closed stretch the market is in at `at`: the session that closed last and the next
 * open. Null while a session day is in progress (pre-close, including a lunch break), so a
 * caller never treats a lunch break as "closed until tomorrow". Used to keep price data
 * cached while nothing can change (se-eodhd closedMarket.js).
 * @param {ExchangeSession} session
 * @param {Date} [at]
 * @returns {{ lastSessionDate: string, closedAt: Date, opensAt: Date } | null}
 */
export function closedMarketWindow(session, at = new Date()) {
  const normalized = normalizeSession(session);
  const parts = getZonedDateParts(normalized.timezone, at);
  const todayKey = getZonedLocalDateKey(normalized.timezone, at);
  if (isTradingDay(normalized, parts.weekday, todayKey)) {
    const nowMinutes = minutesOfDay(parts.hour, parts.minute);
    const openMinutes = sessionTimeToMinutes(normalized.open);
    const closeMinutes = sessionTimeToMinutes(
      getEffectiveCloseTime(normalized, todayKey),
    );
    if (nowMinutes >= openMinutes && nowMinutes < closeMinutes) return null;
  }
  const last = lastCompletedSession(normalized, at);
  if (!last) return null;
  const opensAt = new Date(
    at.getTime() + minutesUntilNextSessionOpen(normalized, at) * 60_000,
  );
  if (opensAt.getTime() <= at.getTime()) return null;
  return { lastSessionDate: last.dateKey, closedAt: last.closedAt, opensAt };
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
