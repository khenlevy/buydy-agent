/**
 * `String(value || "").trim().toUpperCase()`: the key normalisation used for symbols,
 * account ids, sides, currencies and exchanges across the IBKR adapter.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function upperTrim(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}
