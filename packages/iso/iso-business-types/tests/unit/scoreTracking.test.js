import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCORE_BACKTEST_6M,
  TRACKED_SCORE_IDS,
  PICK_SCORE_VERSION,
  assessScoreTrack,
  dateDaysBefore,
  separateOutcomes,
} from '../../src/index.js';

const TODAY = '2027-06-20';

function record(daysAgo, over = {}) {
  return {
    date: dateDaysBefore(TODAY, daysAgo),
    pool: 6000,
    trainedTo: '2026-06-30',
    scores: Object.fromEntries(
      TRACKED_SCORE_IDS.map((id) => [
        id,
        { version: 'v1', scored: 6000, kept: 20 },
      ]),
    ),
    inputs: [{ path: 'ROECurrent', share: 0.9, trained: 0.88 }],
    outcomes: [],
    ...over,
  };
}
const healthy = () => [0, 1, 2, 3].map((d) => record(d));
const codes = (records, today = TODAY) =>
  assessScoreTrack(records, { today }).map((p) => p.code);

test('healthy records raise nothing', () => {
  assert.deepEqual(codes(healthy()), []);
});

test('no record, and an old record, are told apart', () => {
  assert.deepEqual(codes([]), ['score_record_missing']);
  assert.deepEqual(codes([record(4)]), ['score_record_stale']);
});

test('a score that stopped, or covers far fewer stocks, is named', () => {
  const records = healthy();
  records[0].scores.trees = { version: null, scored: 0, kept: 0 };
  records[0].scores.pick = { version: 'v1', scored: 4000, kept: 20 };
  const problems = assessScoreTrack(records, { today: TODAY });
  assert.deepEqual(
    problems.map((p) => [p.code, p.score]),
    [
      ['score_missing', 'trees'],
      ['score_coverage_drop', 'pick'],
    ],
  );
});

test('a pick list that turned over is flagged, unless the version changed', () => {
  const records = healthy();
  records[0].scores.trees.kept = 5;
  assert.deepEqual(codes(records), ['score_picks_jumped']);
  records[0].scores.trees.version = 'v2';
  assert.deepEqual(codes(records), []);
});

test('inputs are held against recent days and against training', () => {
  const dropped = healthy();
  dropped[0].inputs = [{ path: 'ROECurrent', share: 0.78, trained: 0.88 }];
  assert.deepEqual(codes(dropped), ['score_input_dropped']);
  const off = healthy().map((r) => ({
    ...r,
    inputs: [{ path: 'PriceToEarningsCurrent', share: 0.8, trained: 0.55 }],
  }));
  assert.deepEqual(codes(off), ['score_input_off_training']);
});

test('weak results need three months that do not overlap', () => {
  const withResult = (daysAgo, lead) =>
    record(daysAgo, {
      outcomes: [
        {
          horizon: '1M',
          pickedOn: dateDaysBefore(TODAY, daysAgo + 40),
          scores: { trees: { version: 'v1', lead, ic: lead } },
        },
      ],
    });
  const daily = Array.from({ length: 79 }, (_, d) => withResult(d, -0.02));
  assert.equal(separateOutcomes(daily, 'trees', '1M').length, 2);
  assert.deepEqual(codes(daily), []);
  const longer = Array.from({ length: 81 }, (_, d) => withResult(d, -0.02));
  assert.deepEqual(codes(longer), ['score_results_weak']);
});

test('retraining is due a year after the training data ends', () => {
  const today = '2027-07-01';
  const fresh = record(0);
  assert.deepEqual(codes([{ ...fresh, date: today }], today), [
    'score_model_retrain_due',
  ]);
});

test('the backtest figures belong to the shipped pick score version', () => {
  assert.ok(SCORE_BACKTEST_6M[PICK_SCORE_VERSION]?.pick);
});
