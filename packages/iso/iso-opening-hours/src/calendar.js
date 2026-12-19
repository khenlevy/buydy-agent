import {
  DEFAULT_LEGACY_CLOSE_HOUR,
  DEFAULT_LEGACY_OPEN_HOUR,
  DEFAULT_WORKING_DAYS,
} from './sessionTypes.js';
import {
  legacyHourToSessionTime,
  parseSessionTime,
  sessionTimeToMinutes,
} from './sessionTime.js';

/** @typedef {import('./sessionTypes.js').ExchangeSession} ExchangeSession */
/** @typedef {import('./sessionTypes.js').HolidayEntry} HolidayEntry */

const WEEKDAY_MAP = Object.freeze({
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
});

/**
 * @param {string} weekdayShort
 * @returns {number}
 */
export function weekdayShortToNumber(weekdayShort) {
  return WEEKDAY_MAP[weekdayShort] ?? -1;
}

/**
 * @param {string | null | undefined} workingDaysCsv e.g. "Mon, Tue, Wed, Thu, Fri"
 * @returns {number[]}
 */
export function parseWorkingDaysCsv(workingDaysCsv) {
  if (!workingDaysCsv || typeof workingDaysCsv !== 'string') {
    return [...DEFAULT_WORKING_DAYS];
  }
  const tokens = workingDaysCsv
    .split(/[,;\s]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const days = tokens
    .map((token) => {
      const normalized =
        token.length >= 3
          ? token.charAt(0).toUpperCase() + token.slice(1, 3).toLowerCase()
          : token;
      return WEEKDAY_MAP[normalized] ?? WEEKDAY_MAP[normalized.slice(0, 3)];
    })
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
  return days.length
    ? [...new Set(days)].sort((a, b) => a - b)
    : [...DEFAULT_WORKING_DAYS];
}

/** @param {number} dayNum @param {number[]} workingDays */
export function isWorkingDayNumber(dayNum, workingDays) {
  return workingDays.includes(dayNum);
}

/**
 * @param {Record<string, unknown> | null | undefined} holidays
 * @returns {Record<string, HolidayEntry>}
 */
export function normalizeHolidayMap(holidays) {
  if (!holidays || typeof holidays !== 'object') {
    return {};
  }
  /** @type {Record<string, HolidayEntry>} */
  const out = {};
  for (const [dateKey, raw] of Object.entries(holidays)) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
      !raw ||
      typeof raw !== 'object'
    ) {
      continue;
    }
    const entry = /** @type {Record<string, unknown>} */ (raw);
    const typeRaw = String(
      entry.type ?? entry.Type ?? 'official',
    ).toLowerCase();
    /** @type {HolidayEntry['type']} */
    let type = 'official';
    if (typeRaw === 'earlyclose' || typeRaw === 'early_close') {
      type = 'earlyClose';
    } else if (typeRaw === 'bank') {
      type = 'bank';
    }
    out[dateKey] = {
      type,
      name:
        typeof entry.name === 'string'
          ? entry.name
          : typeof entry.Holiday === 'string'
            ? entry.Holiday
            : undefined,
      close:
        type === 'earlyClose'
          ? parseSessionTime(
              entry.close ?? entry.earlyClose ?? entry.EarlyClose ?? '13:00:00',
            )
          : undefined,
    };
  }
  return out;
}

/**
 * @param {Partial<ExchangeSession> | null | undefined} session
 * @returns {ExchangeSession}
 */
export function normalizeSession(session) {
  const timezone = session?.timezone ?? 'UTC';
  const open = parseSessionTime(
    session?.open ?? legacyHourToSessionTime(DEFAULT_LEGACY_OPEN_HOUR),
  );
  const close = parseSessionTime(
    session?.close ?? legacyHourToSessionTime(DEFAULT_LEGACY_CLOSE_HOUR),
  );
  const workingDays =
    Array.isArray(session?.workingDays) && session.workingDays.length
      ? [...session.workingDays]
      : [...DEFAULT_WORKING_DAYS];
  const lunchBreak =
    session?.lunchBreak?.start && session?.lunchBreak?.end
      ? {
          start: parseSessionTime(session.lunchBreak.start),
          end: parseSessionTime(session.lunchBreak.end),
        }
      : null;
  const weekdayClose = {};
  for (const [day, time] of Object.entries(session?.weekdayClose || {})) {
    weekdayClose[Number(day)] = parseSessionTime(time);
  }

  return {
    timezone,
    open,
    close,
    workingDays,
    lunchBreak,
    weekdayClose,
    holidays: normalizeHolidayMap(session?.holidays),
  };
}

/**
 * @param {string | null | undefined} dateKey
 * @param {Record<string, HolidayEntry>} holidays
 * @returns {HolidayEntry | null}
 */
export function getHolidayForDate(dateKey, holidays) {
  if (!dateKey) return null;
  return holidays[dateKey] ?? null;
}

/**
 * @param {string} dateKey
 * @param {Record<string, HolidayEntry>} holidays
 */
export function isFullDayClosedHoliday(dateKey, holidays) {
  const holiday = getHolidayForDate(dateKey, holidays);
  if (!holiday) return false;
  return holiday.type === 'official' || holiday.type === 'bank';
}

/** Weekday (Sun=0) of a local YYYY-MM-DD date. */
function localWeekday(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** @param {ExchangeSession} session @param {string} dateKey */
export function getEffectiveCloseTime(session, dateKey) {
  const holiday = getHolidayForDate(dateKey, session.holidays);
  if (holiday?.type === 'earlyClose' && holiday.close) {
    return holiday.close;
  }
  // A regular short day (Tel Aviv Friday): close by weekday of the local date.
  const short =
    session.weekdayClose && dateKey
      ? session.weekdayClose[localWeekday(dateKey)]
      : null;
  return short ?? session.close;
}

/** @param {ExchangeSession} session @param {string} weekdayShort @param {string} dateKey */
export function isTradingDay(session, weekdayShort, dateKey) {
  const dayNum = weekdayShortToNumber(weekdayShort);
  if (dayNum < 0 || !isWorkingDayNumber(dayNum, session.workingDays)) {
    return false;
  }
  return !isFullDayClosedHoliday(dateKey, session.holidays);
}

/**
 * @param {number} currentMinutes
 * @param {ExchangeSession} session
 * @param {import('./sessionTypes.js').SessionTime} closeTime
 */
export function isWithinSessionMinutes(currentMinutes, session, closeTime) {
  const openMinutes = sessionTimeToMinutes(session.open);
  const closeMinutes = sessionTimeToMinutes(closeTime);
  if (currentMinutes < openMinutes || currentMinutes >= closeMinutes) {
    return false;
  }
  if (session.lunchBreak) {
    const lunchStart = sessionTimeToMinutes(session.lunchBreak.start);
    const lunchEnd = sessionTimeToMinutes(session.lunchBreak.end);
    if (currentMinutes >= lunchStart && currentMinutes < lunchEnd) {
      return false;
    }
  }
  return true;
}
