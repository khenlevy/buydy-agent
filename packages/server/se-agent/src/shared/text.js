/**
 * Trimmed upper-case text. `null`, `undefined`, and `""` become `""`.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function upperText(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}
