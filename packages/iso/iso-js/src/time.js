/**
 * Pure time coercion (no market-calendar semantics).
 */

/**
 * ISO-8601 parse → UTC ms, or `null` if invalid.
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseIsoDateToUtcMs(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/**
 * @param {number} utcMs
 */
export function startOfUtcDayMs(utcMs) {
  const d = new Date(utcMs);
  if (!Number.isFinite(d.getTime())) return null;
  return Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    0,
    0,
    0,
    0,
  );
}

/**
 * @param {number} utcMs
 */
export function endOfUtcDayMs(utcMs) {
  const start = startOfUtcDayMs(utcMs);
  if (start === null) return null;
  return start + 24 * 60 * 60 * 1000 - 1;
}

/**
 * @param {number} utcMs
 * @param {number} minMs
 * @param {number} maxMs
 */
export function clampDateMsToRange(utcMs, minMs, maxMs) {
  if (!Number.isFinite(utcMs)) return null;
  let t = utcMs;
  if (Number.isFinite(minMs) && t < minMs) t = minMs;
  if (Number.isFinite(maxMs) && t > maxMs) t = maxMs;
  return t;
}

/**
 * UTC calendar day as `YYYY-MM-DD`, or empty when the input is not a valid date.
 * @param {unknown} value
 * @returns {string}
 */
export function utcDayKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
}

/** UTC calendar year, or null when the input is not a valid date. */
export function utcYear(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.getUTCFullYear() : null;
}

/**
 * Whole UTC calendar months from `earlier` to `later`.
 * Null when either value is not a valid date.
 */
export function utcMonthDiff(later, earlier) {
  const end = later instanceof Date ? later : new Date(later);
  const start = earlier instanceof Date ? earlier : new Date(earlier);
  if (!Number.isFinite(end.getTime()) || !Number.isFinite(start.getTime()))
    return null;
  return (
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth())
  );
}

/** Copy of `value` shifted by `years` in UTC. Null when the date or the offset is invalid. */
export function addUtcYears(value, years) {
  const date =
    value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(years)) return null;
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date;
}
