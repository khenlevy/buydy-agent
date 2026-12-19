/**
 * What each stocks-cycle job may spend of the EODHD daily quota, and in which order.
 *
 * Every cycle job declares one or more call lanes on its workflow entry (`eodhd`): a
 * priority and an estimate of the weighted calls one run costs. The scanner's daily planner
 * (`@buydy/se-eodhd` createEodhdDailyPlanner) splits each UTC day's quota across the lanes by
 * priority before any job spends, and a job stops cleanly at its allocation.
 *
 * Estimates are weighted calls (fundamentals 10, eod/div/real-time 1), measured from
 * eodhd_api_usage 2026-12-05..12 per run. The planner replaces them with the measured cost of
 * recent runs once there are enough; an `elastic` lane (demand that grows to fill whatever it
 * is given, like fundamentals discovery) keeps the declared value.
 */

/** Lower runs first. */
export const EODHD_CALL_PRIORITY = Object.freeze({
  /** Inputs the heatmaps and the agent read every day: prices, valuation, dividends, metrics. */
  CORE: 1,
  /** Fundamentals refetch of forced and stale large caps. */
  FUNDAMENTALS_REFRESH: 2,
  /** ETF catalog, prices and metric bank. */
  ETF: 3,
  /** Fundamentals of names not yet known to be large caps. */
  DISCOVERY: 4,
});

const PRIORITIES = new Set(Object.values(EODHD_CALL_PRIORITY));

/**
 * @typedef {{ lane: string, priority: number, estimatedCallsPerRun: number, elastic?: boolean }} EodhdCallLaneDecl
 * @typedef {EodhdCallLaneDecl & { job: string, order: number }} EodhdCallLane
 */

/**
 * The call lanes of a workflow, in workflow order. Skipped jobs have none.
 * @param {Array<{ name: string, skipped?: boolean, eodhd?: { lanes?: EodhdCallLaneDecl[] } }>} workflow
 * @returns {EodhdCallLane[]}
 */
export function getEodhdCallLanes(workflow) {
  const lanes = [];
  workflow.forEach((job, order) => {
    if (job.skipped) return;
    for (const decl of job.eodhd?.lanes ?? []) {
      lanes.push({ ...decl, job: job.name, order });
    }
  });
  return lanes;
}

/**
 * Names of non-skipped workflow jobs whose `eodhd` declaration is missing or invalid.
 * @param {Array<{ name: string, skipped?: boolean, eodhd?: { lanes?: EodhdCallLaneDecl[] } }>} workflow
 * @returns {string[]}
 */
export function findInvalidEodhdCallDeclarations(workflow) {
  const bad = [];
  for (const job of workflow) {
    if (job.skipped) continue;
    const lanes = job.eodhd?.lanes;
    const ok =
      Array.isArray(lanes) &&
      lanes.length > 0 &&
      lanes.every(
        (l) =>
          typeof l.lane === 'string' &&
          l.lane.length > 0 &&
          PRIORITIES.has(l.priority) &&
          Number.isInteger(l.estimatedCallsPerRun) &&
          l.estimatedCallsPerRun >= 0,
      );
    if (!ok) bad.push(job.name);
  }
  return bad;
}
