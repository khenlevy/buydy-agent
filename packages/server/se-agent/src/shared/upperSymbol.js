/**
 * Trimmed upper-case text for a symbol, exchange, or code. Missing input is "".
 * @param {unknown} value
 * @returns {string}
 */
export function upperSymbol(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}
