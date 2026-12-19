/**
 * Pure comparison helpers for cross-metric verification.
 */

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isUsableMetricValue(value) {
  return value != null && typeof value === "number" && Number.isFinite(value);
}

/**
 * @param {number} a
 * @param {number} b
 * @param {{ absoluteTolerance?: number, relativeTolerance?: number }} [options]
 */
export function valuesEqualWithinTolerance(a, b, options = {}) {
  const absoluteTolerance = options.absoluteTolerance ?? 1e-8;
  const relativeTolerance = options.relativeTolerance ?? 1e-4;

  if (!isUsableMetricValue(a) || !isUsableMetricValue(b)) return false;

  const diff = Math.abs(a - b);
  if (diff <= absoluteTolerance) return true;

  const scale = Math.max(Math.abs(a), Math.abs(b), 1e-12);
  return diff / scale <= relativeTolerance;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 */
export function bothNullOrBothNumeric(a, b) {
  return isUsableMetricValue(a) === isUsableMetricValue(b);
}

/**
 * @param {string|null|undefined} a
 * @param {string|null|undefined} b
 */
export function nullReasonsEqual(a, b) {
  return (a ?? null) === (b ?? null);
}

/**
 * @param {string|null|undefined} reason
 * @param {Set<string>|string[]} allowed
 */
export function nullReasonInSet(reason, allowed) {
  const set = allowed instanceof Set ? allowed : new Set(allowed);
  return set.has(reason ?? "VALUE");
}
