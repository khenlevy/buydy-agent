import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getJobsByTags, getJobs } from '../../src/jobs.js';

describe('jobs catalog (tag filtering accuracy)', () => {
  it('getJobsByTags with array uses OR semantics (union), not nested-array tag regression', () => {
    const daily = getJobsByTags('daily');
    const weekly = getJobsByTags('weekly');
    const both = getJobsByTags(['daily', 'weekly']);
    assert.ok(daily.length >= 1);
    assert.ok(weekly.length >= 1);
    const union = new Set([...daily, ...weekly].map((j) => j.id));
    assert.equal(both.length, union.size);
  });

  it('getJobsByTags single string still works', () => {
    assert.ok(getJobsByTags('daily').length >= 1);
  });

  it('getJobs returns non-empty catalog', () => {
    assert.ok(getJobs().length >= 1);
  });
});
