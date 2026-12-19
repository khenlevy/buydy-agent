import {
  computeRunDurationMs,
  coerceDate,
  isValidRunForDailyChart,
  utcDayKeyFromEndedAt,
} from './duration.js';
import { countDistinctCycles, sortRunsForDay } from './cycleOrdering.js';
import { buildUtcDayRangeKeys } from './formatters.js';

/**
 * Normalize a Mongo/API job row for analytics.
 * @param {object} row
 */
export function mapAnalyticsRunRow(row) {
  const cycleNumber = row.cycleNumber ?? row.metadata?.cycleNumber ?? null;
  const cycledListName =
    row.cycledListName ?? row.metadata?.cycledListName ?? null;
  const isCycleJob = Boolean(cycledListName && cycleNumber != null);

  const startedAt = coerceDate(row.startedAt);
  const endedAt = coerceDate(row.endedAt);

  return {
    id: row.id ?? (row._id != null ? String(row._id) : null),
    name: row.name,
    displayName: row.displayName ?? row.name,
    status: row.status,
    startedAt: startedAt?.toISOString() ?? null,
    endedAt: endedAt?.toISOString() ?? null,
    durationMs: computeRunDurationMs({
      startedAt,
      endedAt,
      durationMs: row.durationMs,
    }),
    cycleNumber,
    cycledListName,
    isCycleJob,
    machineName: row.machineName ?? null,
  };
}

/**
 * @param {Array<object>} runs normalized runs
 */
export function groupRunsByUtcDay(runs) {
  /** @type {Map<string, object[]>} */
  const byDay = new Map();
  for (const run of runs ?? []) {
    if (!isValidRunForDailyChart(run)) continue;
    const day = utcDayKeyFromEndedAt(run.endedAt);
    if (!day) continue;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(run);
  }
  return byDay;
}

/**
 * @param {Array<object>} runs
 * @param {string} date YYYY-MM-DD
 */
function summarizeDay(date, runs) {
  const sorted = sortRunsForDay(runs);
  const cycleJobRunCount = sorted.filter((r) => r.isCycleJob).length;
  const standaloneRunCount = sorted.length - cycleJobRunCount;
  const totalDurationMs = sorted.reduce(
    (sum, r) => sum + (r.durationMs ?? 0),
    0,
  );

  return {
    date,
    runs: sorted,
    jobRunCount: sorted.length,
    cycleCount: countDistinctCycles(sorted),
    cycleJobRunCount,
    standaloneRunCount,
    totalDurationMs,
  };
}

/**
 * Build daily analytics for a fixed UTC day window (includes empty days).
 * @param {Array<object>} rawRuns Mongo lean rows or normalized runs
 * @param {number} days
 */
export function buildDailyAnalytics(rawRuns, days = 90) {
  const normalized = (rawRuns ?? []).map((row) =>
    row.startedAt && typeof row.startedAt === 'string'
      ? row
      : mapAnalyticsRunRow(row),
  );
  const byDay = groupRunsByUtcDay(normalized);
  const dayKeys = buildUtcDayRangeKeys(days);

  return dayKeys.map((date) => {
    const runs = byDay.get(date) ?? [];
    return summarizeDay(date, runs);
  });
}

/**
 * Cycle boundary indices for visual dividers (after sortRunsForDay order).
 * @param {Array<{ isCycleJob?: boolean, cycleNumber?: number|null }>} runs
 * @returns {number[]} indices where a new cycle group starts (excluding 0)
 */
export function findCycleGroupBoundaries(runs) {
  const boundaries = [];
  let prevCycle = null;
  runs.forEach((run, index) => {
    if (!run.isCycleJob) return;
    const cycle = run.cycleNumber;
    if (index > 0 && cycle !== prevCycle && prevCycle != null) {
      boundaries.push(index);
    }
    if (run.isCycleJob) prevCycle = cycle;
  });
  return boundaries;
}
