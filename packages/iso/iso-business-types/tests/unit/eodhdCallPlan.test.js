import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EODHD_CALL_PRIORITY,
  findInvalidEodhdCallDeclarations,
  getEodhdCallLanes,
  getStocksCycleWorkflow,
} from '../../src/index.js';

test('every non-skipped stocks cycle job declares its EODHD lanes', () => {
  assert.deepEqual(findInvalidEodhdCallDeclarations(getStocksCycleWorkflow()), []);
});

test('a job without a declaration is reported', () => {
  const wf = [
    { name: 'a', eodhd: { lanes: [{ lane: 'a', priority: 1, estimatedCallsPerRun: 5 }] } },
    { name: 'b' },
    { name: 'c', eodhd: { lanes: [{ lane: 'c', priority: 9, estimatedCallsPerRun: 5 }] } },
    { name: 'd', skipped: true },
  ];
  assert.deepEqual(findInvalidEodhdCallDeclarations(wf), ['b', 'c']);
});

test('lanes carry the job name and workflow order; fundamentals has refresh and discovery', () => {
  const lanes = getEodhdCallLanes(getStocksCycleWorkflow());
  const fundamentals = lanes.filter((l) => l.job === 'syncFundamentalsLargeCap');
  assert.deepEqual(
    fundamentals.map((l) => [l.lane, l.priority]),
    [
      ['fundamentalsRefresh', EODHD_CALL_PRIORITY.FUNDAMENTALS_REFRESH],
      ['fundamentalsDiscovery', EODHD_CALL_PRIORITY.DISCOVERY],
    ],
  );
  assert.ok(lanes.every((l) => Number.isInteger(l.order)));
  assert.ok(!lanes.some((l) => l.job === 'syncTechnicalsLargeCap'), 'skipped job has no lane');
});
