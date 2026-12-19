import {
  DCF_NOT_APPLICABLE_FINANCIAL,
  DEBT_NOT_REPORTED,
  INDUSTRY_UNKNOWN,
  majorCurrencyForQuote,
  quoteMinorUnitScale,
  STATEMENT_CURRENCY_MIXED,
} from "@buydy/iso-business-types";

function currencyCode(value) {
  const raw = String(value || "").trim();
  return raw ? String(majorCurrencyForQuote(raw) || raw).toUpperCase() : null;
}

/** Currency the company's latest statements are in, as the source names it. */
function reportedCurrency(company) {
  const financials = company?.financials || {};
  for (const statement of [
    financials.incomeStatement,
    financials.balanceSheet,
    financials.cashFlow,
  ]) {
    for (const row of [statement?.quarterly?.[0], statement?.annual?.[0]]) {
      const code = currencyCode(row?.currency_symbol);
      if (code) return code;
    }
  }
  return null;
}

function valuationMetadata(company) {
  return company?.metrics?.valuationDCF?.metadata || company?.models?.dcf?.metadata || {};
}

const WITHHELD_REASON_CODES = new Set([
  STATEMENT_CURRENCY_MIXED,
  DCF_NOT_APPLICABLE_FINANCIAL,
  DEBT_NOT_REPORTED,
  INDUSTRY_UNKNOWN,
]);

/**
 * The scanner withheld the valuation: the statement amounts change currency between periods, or the
 * company is a bank, broker or insurer, which a DCF does not describe, or its debt or industry is
 * not reported. None is a broken thesis, so it may not sell a holding, and the stored N/A or LOW
 * never clears the buy bar. Conflicting currency labels alone
 * are not a reason: the amounts still share one currency (PXT.TO, 2026-12-17).
 */
export function isValuationWithheld(company) {
  const dcf = company?.metrics?.valuationDCF || company?.models?.dcf || {};
  return WITHHELD_REASON_CODES.has(dcf.reasonCode || dcf.metadata?.reasonCode);
}

/**
 * A stored valuation that read the statements as if they were in the listing's currency: the
 * scanner had no exchange rate. Its upside is wrong by that rate, in either direction
 * (DNO.OL, 2026-12-16: USD read as NOK, -34% instead of +374%), so it may neither sell a holding
 * nor support a buy. Statements are never in pence, cents or agorot, so a valuation in a minor unit
 * (Tel Aviv rows in ILA, 100x off) always skipped the conversion. Null when the valuation was converted, needs no conversion, or the statement
 * currency is not in the company document.
 *
 * @param {object|null|undefined} company deep-dive company
 * @returns {{ used: string, reported: string }|null}
 */
export function unconvertedValuation(company) {
  const meta = valuationMetadata(company);
  const minorUnit = quoteMinorUnitScale(meta.statementCurrency) !== 1;
  const used = minorUnit ? String(meta.statementCurrency) : currencyCode(meta.statementCurrency);
  const listing = currencyCode(meta.priceCurrency);
  const reported = reportedCurrency(company);
  if (!used || !listing || !reported) return null;
  return minorUnit || (used === listing && reported !== listing) ? { used, reported } : null;
}
