/**
 * ISO timestamp, or null when the value is not a real date.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function toIsoTime(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
