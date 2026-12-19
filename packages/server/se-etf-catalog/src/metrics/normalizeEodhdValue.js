const EODHD_MISSING_STRINGS = new Set(["", "-", "NA", "N/A", "NONE", "NULL"]);

export function isEodhdMissingString(raw) {
  if (raw == null) return true;
  const s = String(raw).trim();
  if (!s) return true;
  return EODHD_MISSING_STRINGS.has(s.toUpperCase());
}

/**
 * @param {unknown} raw
 * @param {{ zeroAsMissing?: boolean }} [options]
 * @returns {number|null}
 */
export function parseEodhdNumber(raw, { zeroAsMissing = false } = {}) {
  if (isEodhdMissingString(raw)) return null;
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw));
  if (!Number.isFinite(n)) return null;
  if (zeroAsMissing && n === 0) return null;
  return n;
}

/**
 * Normalize a numeric EODHD field for storage: every percentage is stored as a fraction.
 *
 * - `percentPoints` format or `eodhdPercentPoints`: EODHD sends points (1.25 = 1.25%), divided by 100.
 * - `percent` format alone: EODHD already sends a fraction (NetExpenseRatio 0.0003 = 0.03%),
 *   stored as is. Same rule as the ETF screener's field reader.
 *
 * @param {unknown} raw
 * @param {{ format?: string, zeroAsMissing?: boolean, eodhdPercentPoints?: boolean }} [options]
 * @returns {number|null}
 */
export function normalizeEodhdNumericValue(
  raw,
  { format, zeroAsMissing = false, eodhdPercentPoints = false } = {}
) {
  const n = parseEodhdNumber(raw, { zeroAsMissing });
  if (n == null) return null;
  if (eodhdPercentPoints || format === "percentPoints") {
    return n / 100;
  }
  return n;
}
