import { getJobColor } from './colors.js';

/**
 * ApexCharts rangeBar data — one segment per job run.
 * @param {Array<{ date: string, runs: Array<object> }>} dailyBuckets
 * @param {(name: string) => string} [colorFn]
 */
export function buildPerRunRangeBarSeries(dailyBuckets, colorFn = getJobColor) {
  const data = [];

  for (const day of dailyBuckets ?? []) {
    for (const run of day.runs ?? []) {
      const startMs = new Date(run.startedAt).getTime();
      const endMs = new Date(run.endedAt).getTime();
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;

      data.push({
        x: day.date,
        y: [startMs, endMs],
        fillColor: colorFn(run.name),
        meta: {
          ...run,
          date: day.date,
        },
      });
    }
  }

  return { data };
}

/**
 * Per-day totals for a stacked duration summary line (optional overlay).
 * @param {Array<{ date: string, totalDurationMs: number, jobRunCount: number, cycleCount: number }>} dailyBuckets
 */
export function buildDailyTotalsSeries(dailyBuckets) {
  return (dailyBuckets ?? []).map((day) => ({
    date: day.date,
    totalDurationMs: day.totalDurationMs ?? 0,
    jobRunCount: day.jobRunCount ?? 0,
    cycleCount: day.cycleCount ?? 0,
  }));
}
