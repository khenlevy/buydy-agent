/** Pure count-based predicates that decide whether one job's result is degraded. */

/** Work was attempted, nothing written, nothing failed: every item was skipped. */
export function isAllSkippedWithoutWrites(result) {
  const processed = result.processed ?? 0;
  const updated = result.updated ?? 0;
  const skipped = result.skipped ?? 0;
  const failed = result.failed ?? 0;
  return processed > 0 && updated === 0 && failed === 0 && skipped >= processed;
}

/** Work was attempted, some failed, nothing written. */
function isFailedWithoutWrites(result) {
  const failed = result.failed ?? 0;
  const updated = result.updated ?? 0;
  const processed = result.processed ?? 0;
  return processed > 0 && failed > 0 && updated === 0;
}

/** Default rule for jobs without a dedicated one. */
export function isGenericDegraded(result) {
  return isFailedWithoutWrites(result) || isAllSkippedWithoutWrites(result);
}

/** ETF fundamentals: catalog present but every fetch failed. */
export function isEtfFundamentalsDegraded(result) {
  const total = result.total ?? result.catalogCount ?? 0;
  const useful = (result.successCount ?? 0) + (result.skippedCount ?? 0);
  return total > 0 && useful === 0 && (result.failedCount ?? 0) > 0;
}

/** ETF label percentiles: labels processed but no pair or percentile written. */
export function isEtfLabelPercentilesDegraded(result) {
  const processed = result.processed ?? 0;
  const metricPairsWritten = result.metricPairsWritten ?? 0;
  const percentilesWritten = result.percentilesWritten ?? 0;
  const failed = result.failed ?? 0;
  return (
    processed > 0 &&
    metricPairsWritten === 0 &&
    percentilesWritten === 0 &&
    failed === 0
  );
}

/** Valuation large cap: empty universe even without the standard message. */
export function isValuationLargeCapDegraded(result) {
  const processed = result.processed ?? 0;
  const totalLargeCaps = result.totalLargeCaps ?? result.totalStocks ?? 0;
  return processed === 0 && totalLargeCaps === 0;
}

/** Large-cap marking: nothing found, unless everything was deliberately skipped. */
export function isLargeCapMarkingDegraded(result) {
  const total = result.total ?? result.totalStocks ?? 0;
  const skipped = result.skipped ?? 0;
  if (total === 0 && skipped > 0) return false;
  return total === 0;
}

/** Disclosure fundamentals: any failure re-runs the job. */
export function isDisclosureFundamentalsDegraded(result) {
  const failed = result.failed ?? result.errors ?? 0;
  return failed > 0;
}

/** Indexes: failures and no index updated. */
export function isIndexesDegraded(result) {
  const updated = result.updated ?? 0;
  const failed = result.failed ?? 0;
  return failed > 0 && updated === 0;
}
