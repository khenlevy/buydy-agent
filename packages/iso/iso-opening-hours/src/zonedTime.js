const ZONED_PARTS_FORMAT = Object.freeze({
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const formatterByTimezone = new Map();

function getZonedPartsFormatter(timezone) {
  let formatter = formatterByTimezone.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      ...ZONED_PARTS_FORMAT,
    });
    formatterByTimezone.set(timezone, formatter);
  }
  return formatter;
}

/**
 * Local calendar parts in an IANA timezone.
 * @param {string} timezone
 * @param {Date} at
 * @returns {{ weekday: string, hour: number, minute: number, year: number, month: number, day: number }}
 */
export function getZonedDateParts(timezone, at) {
  const formatter = getZonedPartsFormatter(timezone);
  const parts = formatter.formatToParts(at);
  const pick = (type) => parts.find((part) => part.type === type)?.value ?? '';

  return {
    weekday: pick('weekday'),
    year: parseInt(pick('year'), 10) || 0,
    month: parseInt(pick('month'), 10) || 0,
    day: parseInt(pick('day'), 10) || 0,
    hour: parseInt(pick('hour'), 10) || 0,
    minute: parseInt(pick('minute'), 10) || 0,
  };
}

/**
 * Convert local wall-clock parts in an IANA timezone to an absolute Date.
 * Two offset-correction passes handle DST boundaries without minute scanning.
 *
 * @param {string} timezone
 * @param {{ year: number, month: number, day: number, hour: number, minute: number }} local
 */
export function zonedDateTimeToDate(timezone, local) {
  const desiredUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
  );
  let candidateMs = desiredUtc;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const observed = getZonedDateParts(timezone, new Date(candidateMs));
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
    );
    candidateMs += desiredUtc - observedAsUtc;
  }

  return new Date(candidateMs);
}

/**
 * Local calendar date key YYYY-MM-DD in the exchange timezone.
 * @param {string} timezone
 * @param {Date} at
 */
export function getZonedLocalDateKey(timezone, at) {
  const parts = getZonedDateParts(timezone, at);
  const pad = (n) => String(n).padStart(2, '0');
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

/** @param {string} weekdayShort Intl short weekday e.g. Mon, Sat */
export function isWeekendWeekday(weekdayShort) {
  return weekdayShort === 'Sat' || weekdayShort === 'Sun';
}

/** @param {number} hour @param {number} minute */
export function minutesOfDay(hour, minute) {
  return hour * 60 + minute;
}

/** @param {number} totalMinutes */
export function formatOpensInMessage(totalMinutes) {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `Opens in ${h}h ${m}m`;
}

/** @param {number} totalMinutes */
export function formatClosesInMessage(totalMinutes) {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `Closes in ${h}h ${m}m`;
}

/**
 * @deprecated Use sessionClock.minutesUntilNextSessionOpen with ExchangeSession.
 * Legacy whole-hour open countdown (weekday-only, no holidays).
 */
export function minutesUntilNextSessionOpenLegacy(timezone, openHour, after) {
  const openMinutes = openHour * 60;
  const parts = getZonedDateParts(timezone, after);
  const currentMinutes = minutesOfDay(parts.hour, parts.minute);

  if (!isWeekendWeekday(parts.weekday) && currentMinutes < openMinutes) {
    return openMinutes - currentMinutes;
  }

  let t = after.getTime() + 60_000;
  const deadline = after.getTime() + 8 * 24 * 60 * 60 * 1000;

  while (t <= deadline) {
    const next = getZonedDateParts(timezone, new Date(t));
    const mins = minutesOfDay(next.hour, next.minute);
    if (!isWeekendWeekday(next.weekday) && mins === openMinutes) {
      return Math.max(0, Math.round((t - after.getTime()) / 60_000));
    }
    t += 60_000;
  }

  return 60;
}

/**
 * @deprecated Use sessionClock.isWithinTradingSession.
 * Legacy whole-hour session check (weekday-only, no holidays).
 */
export function isWithinSessionLegacy(parts, hours) {
  if (isWeekendWeekday(parts.weekday)) {
    return false;
  }
  const currentMinutes = minutesOfDay(parts.hour, parts.minute);
  const openMinutes = hours.open * 60;
  const closeMinutes = hours.close * 60;
  return currentMinutes >= openMinutes && currentMinutes < closeMinutes;
}

// Back-compat aliases used by older imports/tests during migration
export const minutesUntilNextSessionOpen = minutesUntilNextSessionOpenLegacy;
export const isWithinSession = isWithinSessionLegacy;
