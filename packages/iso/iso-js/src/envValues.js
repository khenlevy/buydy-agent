/**
 * Parse raw config strings (env vars, query params). Pure: callers pass the raw value,
 * so this stays isomorphic. Blank means "unset" everywhere.
 */

const OFF_VALUES = new Set(['0', 'false', 'no', 'off']);
const ON_VALUES = new Set(['1', 'true', 'yes', 'on']);

/**
 * @param {unknown} raw
 * @returns {string} trimmed lower-case token, `''` when unset
 */
export function configToken(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase();
}

/**
 * @param {unknown} raw
 * @returns {boolean} true for `0` / `false` / `no` / `off`
 */
export function isOffValue(raw) {
  return OFF_VALUES.has(configToken(raw));
}

/**
 * @param {unknown} raw
 * @returns {boolean} true for `1` / `true` / `yes` / `on`
 */
export function isOnValue(raw) {
  return ON_VALUES.has(configToken(raw));
}

/**
 * Comma-separated list, trimmed, blanks dropped. `[]` when unset.
 * @param {unknown} raw
 * @returns {string[]}
 */
export function parseCsvList(raw) {
  return String(raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Integer knob. Unset, blank or non-numeric → `fallback`; above `max` → `max`;
 * below `min` → `fallback`, or `min` when `belowMin: 'clamp'`. Decimals are floored.
 *
 * @param {unknown} raw
 * @param {{ fallback: number, min?: number, max?: number, belowMin?: 'fallback' | 'clamp' }} opts
 * @returns {number}
 */
export function parseBoundedInt(
  raw,
  { fallback, min = 0, max = Number.POSITIVE_INFINITY, belowMin = 'fallback' },
) {
  const s = String(raw ?? '').trim();
  if (s === '') return fallback;
  const n = Number(s);
  if (!Number.isFinite(n)) return fallback;
  if (n < min) return belowMin === 'clamp' ? min : fallback;
  return Math.min(max, Math.floor(n));
}

/**
 * Why {@link parseBoundedInt} would not use `raw` as written. Unset or blank is not an issue.
 *
 * @param {unknown} raw
 * @param {{ min?: number, max?: number }} [bounds]
 * @returns {'not_a_number' | 'below_min' | 'above_max' | null}
 */
export function boundedIntIssue(
  raw,
  { min = 0, max = Number.POSITIVE_INFINITY } = {},
) {
  const s = String(raw ?? '').trim();
  if (s === '') return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return 'not_a_number';
  if (n < min) return 'below_min';
  if (Math.floor(n) > max) return 'above_max';
  return null;
}
