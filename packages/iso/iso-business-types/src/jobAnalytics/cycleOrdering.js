import { getStocksCycleWorkflow } from '../cycleWorkflow.js';

let workflowIndexCache = null;

function getWorkflowIndexByFunctionName() {
  if (workflowIndexCache) return workflowIndexCache;
  const map = new Map();
  getStocksCycleWorkflow().forEach((job, index) => {
    map.set(job.functionName, index);
  });
  workflowIndexCache = map;
  return map;
}

/**
 * @param {{ isCycleJob?: boolean, cycleNumber?: number|null, name?: string }} run
 */
function cycleSortKey(run) {
  if (!run.isCycleJob) return [1, 0, 0];
  const cycle =
    typeof run.cycleNumber === 'number' && Number.isFinite(run.cycleNumber)
      ? run.cycleNumber
      : 0;
  const wfIndex = getWorkflowIndexByFunctionName().get(run.name) ?? 999;
  return [0, cycle, wfIndex];
}

/**
 * Cycle jobs first (by cycle #, workflow order); standalone jobs after.
 * @param {Array<object>} runs
 */
export function sortRunsForDay(runs) {
  return [...(runs ?? [])].sort((a, b) => {
    const ka = cycleSortKey(a);
    const kb = cycleSortKey(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i]) return ka[i] - kb[i];
    }
    const aStart = new Date(a.startedAt).getTime();
    const bStart = new Date(b.startedAt).getTime();
    return aStart - bStart;
  });
}

/**
 * Distinct cycle numbers among cycle jobs in a day.
 * @param {Array<{ isCycleJob?: boolean, cycleNumber?: number|null }>} runs
 */
export function countDistinctCycles(runs) {
  const cycles = new Set();
  for (const run of runs ?? []) {
    if (
      run.isCycleJob &&
      typeof run.cycleNumber === 'number' &&
      Number.isFinite(run.cycleNumber)
    ) {
      cycles.add(run.cycleNumber);
    }
  }
  return cycles.size;
}
