/**
 * Shared cycle job result shapes and degraded-completion detection.
 * Used by scanner execution, resume logic, and Jobs API status.
 * Job name -> rule wiring lives here; the rules live in ./cycleJobResult/.
 */
import { CYCLE_JOB_OUTCOME, isResultObject } from './cycleJobResult/outcome.js';
import {
  isEmptyLargeCapResult,
  isEmptyPercentileResult,
} from './cycleJobResult/emptyResults.js';
import {
  isAllSkippedWithoutWrites,
  isDisclosureFundamentalsDegraded,
  isEtfFundamentalsDegraded,
  isEtfLabelPercentilesDegraded,
  isGenericDegraded,
  isIndexesDegraded,
  isLargeCapMarkingDegraded,
  isValuationLargeCapDegraded,
} from './cycleJobResult/degradedRules.js';

export { CYCLE_JOB_OUTCOME } from './cycleJobResult/outcome.js';
export {
  EMPTY_LARGE_CAP_MESSAGE,
  buildEmptyLargeCapResult,
  buildEmptyPercentileResult,
  isEmptyLargeCapResult,
  isEmptyPercentileResult,
} from './cycleJobResult/emptyResults.js';

const LARGE_CAP_SYNC_JOBS = Object.freeze([
  'syncMetricsLargeCap',
  'syncDividendsLargeCap',
  'syncPricePerformanceLargeCap',
  'syncMetricsValuationLargeCap',
  'syncTechnicalsLargeCap',
]);

const PERCENTILE_SYNC_JOBS = Object.freeze([
  'syncSectorPercentiles',
  'syncIndustryPercentiles',
]);

/** Empty-universe check run first; a miss falls through to the job's own rule. */
const EMPTY_UNIVERSE_CHECK_BY_JOB = new Map([
  ...LARGE_CAP_SYNC_JOBS.map((name) => [name, isEmptyLargeCapResult]),
  ...PERCENTILE_SYNC_JOBS.map((name) => [name, isEmptyPercentileResult]),
]);

/** Dedicated degraded rule per job; other jobs use isGenericDegraded. */
const DEGRADED_RULE_BY_JOB = new Map([
  ['syncEtfCatalogFundamentals', isEtfFundamentalsDegraded],
  ['syncEtfCatalogPriceMetrics', isAllSkippedWithoutWrites],
  ['syncEtfCatalogDerivedMetrics', isAllSkippedWithoutWrites],
  ['syncEtfMetricBank', isAllSkippedWithoutWrites],
  ['syncEtfLabelPercentiles', isEtfLabelPercentilesDegraded],
  ['syncMetricsValuationLargeCap', isValuationLargeCapDegraded],
  ['findAndMarkLargeCapStocks', isLargeCapMarkingDegraded],
  ['syncDisclosureFundamentals', isDisclosureFundamentalsDegraded],
  ['syncIndexes', isIndexesDegraded],
]);

/**
 * @param {string} functionName
 * @param {object|null|undefined} result
 */
export function isDegradedCycleJobResult(functionName, result) {
  if (!isResultObject(result)) return false;
  if (result.outcome === CYCLE_JOB_OUTCOME.DEGRADED) return true;
  if (result.outcome === CYCLE_JOB_OUTCOME.SUCCESS) return false;

  const isEmptyUniverse = EMPTY_UNIVERSE_CHECK_BY_JOB.get(functionName);
  if (isEmptyUniverse?.(result)) return true;

  const rule = DEGRADED_RULE_BY_JOB.get(functionName) ?? isGenericDegraded;
  return rule(result);
}

/**
 * True when a "completed" cycle job did not actually produce usable data and should run again.
 * @param {string} functionName
 * @param {{ status?: string, result?: object } | null | undefined} job
 */
export function cycleJobNeedsRerun(functionName, job) {
  if (!job || job.status !== 'completed') return false;
  return isDegradedCycleJobResult(functionName, job.result);
}

/**
 * Derive UI/API job status from persisted job row.
 * @param {{ status?: string, result?: object, name?: string, functionName?: string } | null | undefined} job
 * @param {string} [functionName]
 */
export function deriveCycleJobStatus(
  job,
  functionName = job?.name || job?.functionName,
) {
  if (!job) return 'pending';
  if (job.status === 'completed' && cycleJobNeedsRerun(functionName, job)) {
    return 'needs_rerun';
  }
  return job.status || 'pending';
}

/**
 * Attach outcome: degraded when result matches empty/degraded patterns.
 * @param {string} functionName
 * @param {object|null|undefined} result
 */
export function normalizeCycleJobResult(functionName, result) {
  if (!isResultObject(result)) return result;
  if (result.outcome) return result;
  if (!isDegradedCycleJobResult(functionName, result)) return result;

  return {
    ...result,
    outcome: CYCLE_JOB_OUTCOME.DEGRADED,
  };
}

/**
 * @param {Array<{ skipped?: boolean }>} workflow
 */
export function getActiveCycleWorkflowJobs(workflow) {
  return workflow.filter((job) => !job.skipped);
}

/**
 * Whether every non-skipped workflow job is truly finished (usable completion or intentional skip).
 * @param {Array<{ functionName: string, skipped?: boolean }>} workflow
 * @param {Array<{ name: string, status?: string, result?: object }>} cycleJobs
 */
export function isCycleWorkflowComplete(workflow, cycleJobs) {
  const jobByName = new Map(cycleJobs.map((job) => [job.name, job]));

  return getActiveCycleWorkflowJobs(workflow).every((workflowJob) => {
    const job = jobByName.get(workflowJob.functionName);
    if (!job) return false;
    if (job.status === 'skipped') return true;
    if (job.status === 'completed') {
      return !cycleJobNeedsRerun(workflowJob.functionName, job);
    }
    return false;
  });
}
