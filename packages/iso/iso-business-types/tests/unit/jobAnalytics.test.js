import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRunDurationMs,
  isValidRunForDailyChart,
  utcDayKeyFromEndedAt,
  buildJobsSummaryStats,
  reduceStatusCountRows,
  mapAnalyticsRunRow,
  buildDailyAnalytics,
  sortRunsForDay,
  countDistinctCycles,
  findCycleGroupBoundaries,
  buildPerRunRangeBarSeries,
  formatDurationMs,
  getJobColor,
  buildUtcDayRangeKeys,
} from '../../src/jobAnalytics/index.js';

function utcTodayKey() {
  return buildUtcDayRangeKeys(1)[0];
}

describe('jobAnalytics duration', () => {
  it('computeRunDurationMs from timestamps', () => {
    const ms = computeRunDurationMs({
      startedAt: '2026-07-06T10:00:00.000Z',
      endedAt: '2026-07-06T11:30:00.000Z',
    });
    assert.equal(ms, 90 * 60 * 1000);
  });

  it('computeRunDurationMs prefers explicit durationMs', () => {
    assert.equal(
      computeRunDurationMs({
        startedAt: '2026-07-06T10:00:00.000Z',
        endedAt: '2026-07-06T11:00:00.000Z',
        durationMs: 5000,
      }),
      5000,
    );
  });

  it('utcDayKeyFromEndedAt uses UTC date', () => {
    assert.equal(
      utcDayKeyFromEndedAt('2026-07-06T23:59:00.000Z'),
      '2026-07-06',
    );
    assert.equal(
      utcDayKeyFromEndedAt('2026-07-07T00:01:00.000Z'),
      '2026-07-07',
    );
  });

  it('isValidRunForDailyChart rejects missing endedAt', () => {
    assert.equal(isValidRunForDailyChart({ startedAt: new Date() }), false);
  });
});

describe('jobAnalytics summary', () => {
  it('buildJobsSummaryStats matches table aggregate formulas', () => {
    const stats = buildJobsSummaryStats({
      statusCounts: reduceStatusCountRows([
        { _id: 'completed', count: 80 },
        { _id: 'failed', count: 10 },
        { _id: 'running', count: 2 },
      ]),
      distinctJobNames: 20,
      totalRuns: 100,
    });
    assert.equal(stats.jobTypes, 20);
    assert.equal(stats.totalRuns, 100);
    assert.equal(stats.completedCount, 80);
    assert.equal(stats.failedCount, 10);
    assert.equal(stats.runningCount, 2);
    assert.equal(stats.successRate, 80);
  });
});

describe('jobAnalytics daily buckets', () => {
  it('buildDailyAnalytics buckets by endedAt UTC day', () => {
    const day = utcTodayKey();
    const daily = buildDailyAnalytics(
      [
        {
          _id: '1',
          name: 'syncIndexes',
          status: 'completed',
          startedAt: new Date(`${day}T01:00:00.000Z`),
          endedAt: new Date(`${day}T02:00:00.000Z`),
          metadata: { cycleNumber: 1, cycledListName: 'Stocks Scanner Daily Sync' },
        },
        {
          _id: '2',
          name: 'sendDailyHeatmapEmail',
          status: 'completed',
          startedAt: new Date(`${day}T13:00:00.000Z`),
          endedAt: new Date(`${day}T13:05:00.000Z`),
        },
      ],
      1,
    );
    assert.equal(daily.length, 1);
    assert.equal(daily[0].jobRunCount, 2);
    assert.equal(daily[0].cycleCount, 1);
    assert.equal(daily[0].standaloneRunCount, 1);
    assert.equal(daily[0].cycleJobRunCount, 1);
  });

  it('sortRunsForDay groups cycle jobs before standalone', () => {
    const runs = [
      mapAnalyticsRunRow({
        _id: 'a',
        name: 'sendDailyHeatmapEmail',
        startedAt: new Date('2026-07-06T12:00:00.000Z'),
        endedAt: new Date('2026-07-06T12:01:00.000Z'),
      }),
      mapAnalyticsRunRow({
        _id: 'b',
        name: 'syncIndexes',
        startedAt: new Date('2026-07-06T01:00:00.000Z'),
        endedAt: new Date('2026-07-06T02:00:00.000Z'),
        metadata: { cycleNumber: 2, cycledListName: 'Stocks Scanner Daily Sync' },
      }),
    ];
    const sorted = sortRunsForDay(runs);
    assert.equal(sorted[0].isCycleJob, true);
    assert.equal(sorted[1].isCycleJob, false);
  });

  it('countDistinctCycles counts unique cycle numbers', () => {
    const runs = [
      { isCycleJob: true, cycleNumber: 1 },
      { isCycleJob: true, cycleNumber: 1 },
      { isCycleJob: true, cycleNumber: 2 },
    ];
    assert.equal(countDistinctCycles(runs), 2);
  });

  it('findCycleGroupBoundaries marks cycle transitions', () => {
    const runs = [
      { isCycleJob: true, cycleNumber: 1 },
      { isCycleJob: true, cycleNumber: 1 },
      { isCycleJob: true, cycleNumber: 2 },
    ];
    assert.deepEqual(findCycleGroupBoundaries(runs), [2]);
  });
});

describe('jobAnalytics chartSeries', () => {
  it('buildPerRunRangeBarSeries emits one point per run', () => {
    const day = utcTodayKey();
    const daily = buildDailyAnalytics(
      [
        {
          _id: '1',
          name: 'syncIndexes',
          status: 'completed',
          startedAt: new Date(`${day}T01:00:00.000Z`),
          endedAt: new Date(`${day}T02:00:00.000Z`),
        },
      ],
      1,
    );
    const { data } = buildPerRunRangeBarSeries(daily);
    assert.equal(data.length, 1);
    assert.equal(data[0].x, daily[0].date);
    assert.ok(Array.isArray(data[0].y));
    assert.equal(typeof getJobColor('syncIndexes'), 'string');
  });
});

describe('jobAnalytics formatters', () => {
  it('formatDurationMs handles sub-minute and hours', () => {
    assert.equal(formatDurationMs(500), '500ms');
    assert.equal(formatDurationMs(90_000), '1.5m');
    assert.equal(formatDurationMs(3_600_000), '1.0h');
  });
});
