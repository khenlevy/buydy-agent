import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  transformPercentileForRanking,
  shouldInvertPercentileCategory,
  PERCENTILE_INVERT_CATEGORIES,
} from '../../src/percentileTransform.js';

describe('percentileTransform', () => {
  it('inverts debt category percentiles and clamps', () => {
    const map = { D: { category: 'debt' } };
    assert.equal(transformPercentileForRanking('D', 0.2, map), 0.8);
    assert.equal(transformPercentileForRanking('D', 1.5, map), 0);
    assert.equal(transformPercentileForRanking('D', -0.5, map), 1);
  });

  it('leaves non-inverted metrics unchanged', () => {
    const map = { X: { category: 'dividend' } };
    assert.equal(transformPercentileForRanking('X', 0.35, map), 0.35);
  });

  it('returns null for null, undefined, NaN', () => {
    const map = { X: { category: 'debt' } };
    assert.equal(transformPercentileForRanking('X', null, map), null);
    assert.equal(transformPercentileForRanking('X', undefined, map), null);
    assert.equal(transformPercentileForRanking('X', NaN, map), null);
  });

  it('unknown metric key passes through', () => {
    assert.equal(transformPercentileForRanking('Missing', 0.4, {}), 0.4);
  });

  it('shouldInvertPercentileCategory matches set', () => {
    assert.equal(shouldInvertPercentileCategory('debt'), true);
    assert.equal(shouldInvertPercentileCategory('dividend'), false);
    assert.ok(PERCENTILE_INVERT_CATEGORIES.has('priceToEarnings'));
    assert.ok(PERCENTILE_INVERT_CATEGORIES.has('cost'));
  });
});
