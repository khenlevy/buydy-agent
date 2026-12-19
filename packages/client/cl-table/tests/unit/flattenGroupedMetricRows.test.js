import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { flattenGroupedMetricRows } from '../../src/utils/flattenGroupedMetricRows.js';

describe('flattenGroupedMetricRows', () => {
  const groups = [
    { id: 'water', label: 'Water', children: [{ id: 'PHO' }, { id: 'FIW' }] },
    { id: 'crypto', label: 'Crypto', children: [{ id: 'BITO' }] },
  ];

  it('returns only group rows when nothing expanded', () => {
    const rows = flattenGroupedMetricRows(groups, new Set());
    assert.equal(rows.length, 2);
    assert.equal(rows.every((r) => r.rowKind === 'group'), true);
  });

  it('includes children for expanded groups', () => {
    const rows = flattenGroupedMetricRows(groups, new Set(['water']));
    assert.equal(rows.length, 4);
    assert.deepEqual(
      rows.map((r) => `${r.rowKind}:${r.row.id}`),
      ['group:water', 'leaf:PHO', 'leaf:FIW', 'group:crypto']
    );
  });
});
