/**
 * Pure object helpers (no domain).
 */

/**
 * @param {unknown} value
 */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Pick keys whose values are not `undefined`.
 * @param {Record<string, unknown>} obj
 * @param {string[]} keys
 */
export function pickDefined(obj, keys) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) {
      out[k] = obj[k];
    }
  }
  return out;
}
