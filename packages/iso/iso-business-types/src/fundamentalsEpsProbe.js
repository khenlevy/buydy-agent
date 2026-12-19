/**
 * Shared EODHD fundamentals field names and EPS presence checks.
 * Used by P/E calculators and SEC gap-fill (fill only when EPS/quarterly missing).
 */

export const FUNDAMENTALS_EPS_HIGHLIGHT_KEYS = Object.freeze([
  'EarningsShare',
  'EPSTTM',
  'EpsTTM',
  'epsTTM',
  'DilutedEpsTTM',
  'EPS',
  'EarningsShareDiluted',
]);

export const FUNDAMENTALS_EPS_INCOME_KEYS = Object.freeze([
  'earningsPerShare',
  'eps',
  'epsDiluted',
  'dilutedEPS',
  'epsbasic',
  'epsdiluted',
]);

/**
 * @param {Record<string, unknown> | null | undefined} highlights
 */
export function hasPositiveEpsInHighlights(highlights) {
  if (!highlights) return false;
  for (const key of FUNDAMENTALS_EPS_HIGHLIGHT_KEYS) {
    const value = Number(highlights[key]);
    if (value > 0) return true;
  }
  return false;
}

/**
 * @param {Record<string, unknown> | null | undefined} quarterly
 */
export function hasPositiveEpsInQuarterlyIncome(quarterly) {
  if (!quarterly || typeof quarterly !== 'object') return false;
  const dates = Object.keys(quarterly).sort().reverse();
  for (const date of dates.slice(0, 8)) {
    const entry = quarterly[date];
    if (!entry || typeof entry !== 'object') continue;
    for (const [key, raw] of Object.entries(entry)) {
      const keyLower = key.toLowerCase();
      if (
        !FUNDAMENTALS_EPS_INCOME_KEYS.some(
          (candidate) => candidate.toLowerCase() === keyLower,
        )
      ) {
        continue;
      }
      const value = Number(raw);
      if (value > 0) return true;
    }
  }
  return false;
}

/**
 * @param {Record<string, unknown> | null | undefined} fundamentals
 */
export function hasPositiveEpsInFundamentals(fundamentals) {
  return (
    hasPositiveEpsInHighlights(
      /** @type {Record<string, unknown> | undefined} */ (
        fundamentals?.Highlights
      ),
    ) ||
    hasPositiveEpsInQuarterlyIncome(
      /** @type {Record<string, unknown> | undefined} */ (
        fundamentals?.Financials?.Income_Statement?.quarterly
      ),
    )
  );
}

/**
 * @param {Record<string, unknown> | null | undefined} fundamentals
 */
export function hasQuarterlyIncomeStatement(fundamentals) {
  const quarterly = fundamentals?.Financials?.Income_Statement?.quarterly;
  return Boolean(
    quarterly &&
      typeof quarterly === 'object' &&
      Object.keys(quarterly).length > 0,
  );
}
