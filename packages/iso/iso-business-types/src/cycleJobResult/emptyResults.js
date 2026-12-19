/** Build and detect "nothing to process" cycle job results (large-cap and percentile universes). */
import { CYCLE_JOB_OUTCOME, isResultObject } from './outcome.js';

export const EMPTY_LARGE_CAP_MESSAGE = 'No large cap stocks to process';

/**
 * Standard result when the large-cap universe query returns nothing.
 * Marks outcome degraded so resume logic and UI do not treat this as a real completion.
 */
export function buildEmptyLargeCapResult({
  message = EMPTY_LARGE_CAP_MESSAGE,
  diagnostics = {},
} = {}) {
  return {
    success: true,
    outcome: CYCLE_JOB_OUTCOME.DEGRADED,
    message,
    processed: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    totalStocks: 0,
    ...diagnostics,
  };
}

export function buildEmptyPercentileResult(groupBy) {
  return {
    success: true,
    outcome: CYCLE_JOB_OUTCOME.DEGRADED,
    message: `No ${groupBy}s to process`,
    processed: 0,
    skipped: 0,
    failed: 0,
    totalCompaniesUpdated: 0,
  };
}

function messageOf(result) {
  return typeof result.message === 'string' ? result.message : '';
}

/**
 * @param {object|null|undefined} result
 */
export function isEmptyLargeCapResult(result) {
  if (!isResultObject(result)) return false;
  if (result.outcome === CYCLE_JOB_OUTCOME.DEGRADED) return true;

  const processed = result.processed ?? 0;
  const totalStocks = result.totalStocks ?? result.totalLargeCaps ?? 0;

  return (
    processed === 0 &&
    totalStocks === 0 &&
    messageOf(result).includes('No large cap stocks')
  );
}

/**
 * @param {object|null|undefined} result
 */
export function isEmptyPercentileResult(result) {
  if (!isResultObject(result)) return false;
  if (result.outcome === CYCLE_JOB_OUTCOME.DEGRADED) return true;

  const processed = result.processed ?? 0;
  return (
    processed === 0 &&
    /No (sector|industry)s to process/i.test(messageOf(result))
  );
}
