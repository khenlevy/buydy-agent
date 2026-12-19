import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getMetricsByTags,
  getDividendMetrics,
  getMetricsByCategory,
  getMetrics,
} from '../../src/metrics.js';

describe('metrics catalog (accuracy / regression)', () => {
  it('getMetricsByTags with an array matches ANY tag (OR), not a single composite tag', () => {
    const byYield = getMetricsByTags('yield');
    const byGrowth = getMetricsByTags('growth');
    const byBoth = getMetricsByTags(['yield', 'growth']);
    assert.ok(byYield.length >= 1);
    assert.ok(byGrowth.length >= 1);
    const unionIds = new Set([...byYield, ...byGrowth].map((m) => m.id));
    assert.equal(byBoth.length, unionIds.size);
    for (const m of byBoth) {
      assert.ok(
        m.tags.includes('yield') || m.tags.includes('growth'),
        `${m.id} must match at least one requested tag`,
      );
    }
  });

  it('getDividendMetrics returns only dividend category definitions (array, not whole groups object)', () => {
    const divs = getDividendMetrics();
    assert.ok(Array.isArray(divs));
    assert.ok(divs.length >= 1);
    for (const m of divs) {
      assert.equal(m.category, 'dividend');
    }
    const groups = getMetricsByCategory();
    assert.equal(divs.length, (groups.dividend ?? []).length);
  });

  it('getMetricsByCategory partitions the full catalog without loss', () => {
    const all = getMetrics();
    const fromCategory = Object.values(getMetricsByCategory()).reduce(
      (n, arr) => n + arr.length,
      0,
    );
    assert.equal(all.length, fromCategory);
  });
});
