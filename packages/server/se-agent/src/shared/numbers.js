/**
 * Strict numeric coercion that never turns `null`, `undefined`, `""`, whitespace,
 * or booleans into `0`. Returns `null` when the input is not a finite number.
 *
 * @param {unknown} value
 * @returns {number | null}
 */
export function finiteReading(value) {
  if (value == null || typeof value === "boolean") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Strict positive finite number (`> 0`). Returns `null` otherwise.
 *
 * @param {unknown} value
 * @returns {number | null}
 */
export function finitePositive(value) {
  const n = finiteReading(value);
  return n != null && n > 0 ? n : null;
}
