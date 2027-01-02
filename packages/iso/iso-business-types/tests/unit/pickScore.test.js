import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PICK_SCORE_SIGNALS,
  computePickScore,
  pickScoreRankPaths,
  weightedRankScore,
} from '../../src/index.js';

function ranksBy(pick) {
  const out = { sector: {}, industry: {} };
  for (const signal of PICK_SCORE_SIGNALS)
    out[signal.level][signal.path] = pick(signal);
  return out;
}

const close = (a, b) => Math.abs(a - b) < 1e-6;

test('pick score is zero at the median with full coverage', () => {
  const out = computePickScore(ranksBy(() => 0.5));
  assert.equal(out.score, 0);
  assert.equal(out.coverage, 1);
  assert.equal(out.version, 'backtest-2027-01-v2');
});

test('high ranks on positive weights and low ranks on negative weights score highest', () => {
  const best = computePickScore(ranksBy(({ weight }) => (weight > 0 ? 1 : 0)));
  const worst = computePickScore(ranksBy(({ weight }) => (weight > 0 ? 0 : 1)));
  assert.ok(close(best.score, 0.5));
  assert.ok(close(worst.score, -0.5));
});

test('null under 60% of the weight, and an out-of-range rank counts as missing', () => {
  assert.equal(computePickScore({}).score, null);
  assert.equal(computePickScore(ranksBy(() => 1.5)).score, null);
  const { score, coverage } = weightedRankScore([
    { weight: 0.5, rank: 1 },
    { weight: -0.3, rank: null },
    { weight: 0.2, rank: 0 },
  ]);
  assert.ok(close(coverage, 0.7));
  assert.ok(close(score, (0.5 * 0.5 - 0.2 * 0.5) / 0.7));
});

test('each ranked path is listed under its level', () => {
  const paths = pickScoreRankPaths();
  assert.deepEqual(paths.sector, ['valuationDCF.upsidePct']);
  assert.equal(paths.industry.length, 9);
});
