/**
 * Pure numeric coercion (no API or domain semantics).
 */

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
export function parseNonNegativeInt(value, fallback) {
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * @param {unknown} value
 * @param {number} [fallback=0]
 * @returns {number}
 */
export function toFiniteNonNegativeNumber(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

/**
 * @param {unknown} value
 * @param {number|null|undefined} fallback
 * @returns {number|null|undefined}
 */
export function parseFiniteNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * `null`, `undefined`, and `''` → `null` before coercion (bar history / sparse APIs).
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseFiniteNumberOrNullOnEmpty(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Integer &gt; 0 only; otherwise `defaultValue` (matches `parseInt(x,10) || default` for page sizes).
 * @param {unknown} value
 * @param {number} defaultValue
 */
export function parsePositiveIntDefault(value, defaultValue) {
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n > 0 ? n : defaultValue;
}

/**
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 */
export function parseIntInRange(value, min, max, fallback) {
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/**
 * @param {unknown} value
 * @returns {number|null}
 */
export function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {number|null}
 */
export function ratioOrNull(a, b) {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y) || y === 0) return null;
  return x / y;
}

/**
 * @param {number} n
 * @param {number} decimals
 */
export function roundToDecimals(n, decimals) {
  const x = Number(n);
  const d = Math.floor(Number(decimals));
  if (!Number.isFinite(x) || !Number.isFinite(d) || d < 0) return x;
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

/**
 * `"12.5%"` → `0.125`; invalid → `null`.
 * @param {unknown} value
 * @returns {number|null}
 */
export function parsePercentString(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s.endsWith('%')) return null;
  const n = Number.parseFloat(s.slice(0, -1));
  if (!Number.isFinite(n)) return null;
  return n / 100;
}
