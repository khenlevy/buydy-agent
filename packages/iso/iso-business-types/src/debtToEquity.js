import { SIGNED_CHANGE_PERCENT_LIMIT } from './signedChangeBounds.js';

/**
 * Debt-to-equity when equity is zero or negative. No ratio exists, so the
 * scanner stores this marker, which is also the Metrics schema's upper bound,
 * and the stock ranks below every real ratio. Real ratios reach the hundreds
 * when equity nears zero (600185.SHG 343.9, prod 2027-01-02), so the marker
 * sits far above them; a real ratio past it is stored as null
 * (`out_of_schema_range`). The scanner writes it; the company page names it.
 */
export const DEBT_TO_EQUITY_NEGATIVE_EQUITY = 10000;

/**
 * Debt-to-equity change (percent) when either end has zero or negative equity: the
 * schema's upper bound for the change metrics, above every real change.
 */
export const DEBT_TO_EQUITY_CHANGE_NEGATIVE_EQUITY =
  SIGNED_CHANGE_PERCENT_LIMIT;

/** True for the stored marker of zero or negative equity, never for a ratio. */
export function isNegativeEquityDebtToEquity(value) {
  return value === DEBT_TO_EQUITY_NEGATIVE_EQUITY;
}

/** True for the stored change marker of zero or negative equity, never for a change. */
export function isNegativeEquityDebtToEquityChange(value) {
  return value === DEBT_TO_EQUITY_CHANGE_NEGATIVE_EQUITY;
}
