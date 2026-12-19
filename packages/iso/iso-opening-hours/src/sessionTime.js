/** @typedef {import('./sessionTypes.js').SessionTime} SessionTime */

/**
 * Parse HH:MM or HH:MM:SS into session time parts.
 * @param {string | SessionTime | null | undefined} value
 * @returns {SessionTime}
 */
export function parseSessionTime(value) {
  if (value == null) {
    return { hour: 0, minute: 0 };
  }
  if (typeof value === 'object' && 'hour' in value) {
    return {
      hour: clampHour(value.hour),
      minute: clampMinute(value.minute ?? 0),
    };
  }
  if (typeof value !== 'string') {
    return { hour: 0, minute: 0 };
  }
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) {
    return { hour: 0, minute: 0 };
  }
  return {
    hour: clampHour(parseInt(match[1], 10)),
    minute: clampMinute(parseInt(match[2], 10)),
  };
}

/** @param {SessionTime} time */
export function sessionTimeToMinutes(time) {
  return time.hour * 60 + time.minute;
}

/** @param {SessionTime} time */
export function formatSessionTime(time) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(time.hour)}:${pad(time.minute)}`;
}

/** @param {SessionTime} open @param {SessionTime} close */
export function formatSessionRange(open, close) {
  return `${formatSessionTime(open)}–${formatSessionTime(close)}`;
}

/** @param {number} hour whole hour legacy input */
export function legacyHourToSessionTime(hour) {
  return { hour: clampHour(hour), minute: 0 };
}

function clampHour(hour) {
  if (!Number.isFinite(hour)) return 0;
  return Math.min(23, Math.max(0, Math.trunc(hour)));
}

function clampMinute(minute) {
  if (!Number.isFinite(minute)) return 0;
  return Math.min(59, Math.max(0, Math.trunc(minute)));
}
