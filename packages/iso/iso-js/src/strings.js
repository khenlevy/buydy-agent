/**
 * Pure string helpers (no domain).
 */

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * @param {unknown} value
 * @returns {string|null}
 */
export function emptyToNull(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  return value.length === 0 ? null : value;
}

/**
 * Trim and collapse internal whitespace to single spaces.
 * @param {string} s
 */
export function normalizeWhitespace(s) {
  return String(s).trim().replace(/\s+/g, ' ');
}

/**
 * @param {string} s
 */
export function toTrimmedLower(s) {
  return String(s).trim().toLowerCase();
}

/**
 * Dot-separated path → segments (empty input → `[]`).
 * @param {string} path
 * @returns {string[]}
 */
export function splitDotPath(path) {
  if (path === '' || path == null) return [];
  return String(path).split('.').filter(Boolean);
}

/**
 * @param {string[]} segments
 */
export function joinDotPath(segments) {
  return segments.join('.');
}

/**
 * Escape a string for literal use inside a RegExp (or a Mongo `$regex`).
 * @param {unknown} value
 */
export function escapeRegExp(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
