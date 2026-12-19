/**
 * Round half away from zero (Math.round semantics) to cents.
 *
 * @param {unknown} n
 * @returns {number}
 */
export function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/**
 * Round to four decimals, the precision used for native-currency quotes.
 *
 * @param {unknown} n
 * @returns {number}
 */
export function round4(n) {
  return Math.round(Number(n) * 10000) / 10000;
}
