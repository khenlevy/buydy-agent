import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGeometricMeanRank,
  calculateWeightedRank,
  extractFlatMetricPercentiles,
  extractFlatMetricRawValues,
  hasAllMetricPercentiles,
} from '../../src/rankingScore.js';

const meta = {
  A: { dbField: 'a', category: 'dividend' },
  B: { dbField: 'b', category: 'debt' },
  Nested: { dbField: 'valuationDCF.upsidePct', category: 'valuation' },
};

describe('rankingScore', () => {
  it('calculateWeightedRank averages transformed percentiles', () => {
    const company = { percentiles: { a: 0.5, b: 0.2 } };
    const score = calculateWeightedRank(company, ['A', 'B'], {}, meta);
    assert.ok(score > 0);
    assert.ok(score <= 1);
  });

  it('calculateWeightedRank reads nested dbField paths', () => {
    const company = {
      percentiles: { valuationDCF: { upsidePct: 0.4 } },
    };
    const score = calculateWeightedRank(company, ['Nested'], {}, meta);
    assert.equal(score, 0.4);
  });

  it('calculateGeometricMeanRank returns 0 when any input is missing', () => {
    const company = { percentiles: { a: 0.8 } };
    const score = calculateGeometricMeanRank(company, ['A', 'B'], {}, meta);
    assert.equal(score, 0);
  });

  it('hasAllMetricPercentiles requires every metric', () => {
    assert.equal(
      hasAllMetricPercentiles({ a: 0.5, b: 0.2 }, ['A', 'B'], meta),
      true,
    );
    assert.equal(hasAllMetricPercentiles({ a: 0.5 }, ['A', 'B'], meta), false);
  });

  it('extractFlatMetricPercentiles flattens nested paths by metric key', () => {
    const flat = extractFlatMetricPercentiles(
      { valuationDCF: { upsidePct: 0.33 } },
      ['Nested'],
      meta,
    );
    assert.equal(flat.Nested, 0.33);
  });

  it('extractFlatMetricRawValues flattens nested raw paths by metric key', () => {
    const meta = {
      Nested: { dbField: 'valuationDCF.upsidePct' },
    };
    const flat = extractFlatMetricRawValues(
      { valuationDCF: { upsidePct: 0.12 } },
      ['Nested'],
      meta,
    );
    assert.equal(flat.Nested, 0.12);
  });
});
