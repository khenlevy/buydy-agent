/**
 * Global jobs summary stats (same formulas as job-types table aggregates, whole DB).
 */

/**
 * @param {Record<string, number>} statusCounts
 * @param {number} distinctJobNames
 * @param {number} [totalRuns]
 */
export function buildJobsSummaryStats({
  statusCounts,
  distinctJobNames,
  totalRuns,
}) {
  const counts = statusCounts ?? {};
  const completedCount = counts.completed ?? 0;
  const failedCount = counts.failed ?? 0;
  const runningCount = counts.running ?? 0;
  const scheduledCount = counts.scheduled ?? 0;
  const cancelledCount = counts.cancelled ?? 0;
  const skippedCount = counts.skipped ?? 0;
  const retryingCount = counts.retrying ?? 0;
  const pausedCount = counts.paused ?? 0;

  const total =
    typeof totalRuns === 'number' && Number.isFinite(totalRuns)
      ? totalRuns
      : Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);

  const successRate =
    total > 0 ? Math.round((completedCount / total) * 100) : 0;

  return {
    jobTypes: distinctJobNames ?? 0,
    totalRuns: total,
    completedCount,
    failedCount,
    runningCount,
    scheduledCount,
    cancelledCount,
    skippedCount,
    retryingCount,
    pausedCount,
    successRate,
  };
}

/**
 * Reduce Mongo $group status rows to a map.
 * @param {Array<{ _id: string, count: number }>} rows
 */
export function reduceStatusCountRows(rows) {
  return (rows ?? []).reduce((acc, row) => {
    if (row?._id) acc[row._id] = row.count ?? 0;
    return acc;
  }, {});
}
