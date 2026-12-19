/**
 * Cash-quality `sourceAsOf` is the accounting statement period-end date (quarterly,
 * semi-annual, or annual), not a price timestamp. Treat statements older than 18 months
 * (~548 days) as stale while accepting normal quarterly/semi-annual/annual cadences.
 */
export const CASH_STATEMENT_FRESHNESS_MS = 548 * 24 * 60 * 60 * 1000;

/** True when the statement behind a cash-quality reading is over 18 months old. */
export function isCashStatementStale(finding, now = new Date()) {
  if (!finding?.sourceAsOf) return false;
  const asOf = new Date(finding.sourceAsOf).getTime();
  return Number.isFinite(asOf) && now.getTime() - asOf > CASH_STATEMENT_FRESHNESS_MS;
}

/**
 * The cash-quality label and where its three ratios come from. A stale statement reads as
 * missing, and so do the flat ratio metrics, which come from that same statement.
 *
 * @param {object} row slate, screen or company row
 * @param {(id: string) => number|null} storedRatio flat metric by id
 * @param {(value: unknown) => number|null} toNumber
 * @param {Date} [now]
 * @returns {{ cash: object|null, quality: string, stale: boolean, ratios: Array<number|null> }}
 *   ratios: cash ROE, operating cash to net income, free-cash-flow conversion
 */
export function readCashQuality(row, storedRatio, toNumber, now = new Date()) {
  const cash = row?.cashQuality || row?.metrics?.cashQuality || null;
  if (isCashStatementStale(cash, now)) {
    return { cash, quality: "", stale: true, ratios: [null, null, null] };
  }
  return {
    cash,
    quality: String(cash?.quality || "").toUpperCase(),
    stale: false,
    ratios: [
      toNumber(cash?.cashRoe) ?? storedRatio("CashROECurrent"),
      toNumber(cash?.cfoToNetIncome) ?? storedRatio("CfoToNetIncomeCurrent"),
      toNumber(cash?.fcfConversion) ?? storedRatio("FCFConversionCurrent"),
    ],
  };
}
