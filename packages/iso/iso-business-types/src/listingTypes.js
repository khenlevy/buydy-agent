/**
 * EODHD `exchange-symbol-list` row types. EODHD returns "Common Stock"; Buydy stores it
 * upper-cased ("COMMON STOCK"). Compare through these helpers, never against a literal.
 */

/**
 * @param {unknown} type raw `Type` field from an exchange symbol row
 * @returns {string} upper case, `_`/`-` as spaces ("common_stock" → "COMMON STOCK")
 */
export function normalizeListingType(type) {
  return String(type ?? '')
    .trim()
    .toUpperCase()
    .replace(/[_-]+/g, ' ');
}

/** @param {unknown} type */
export function isCommonStock(type) {
  return normalizeListingType(type) === 'COMMON STOCK';
}

/** @param {unknown} type */
export function isIndexSymbol(type) {
  return normalizeListingType(type) === 'INDEX';
}
