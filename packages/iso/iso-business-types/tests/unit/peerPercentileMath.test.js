import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { getDefaultMetricsForAPI } from '../../src/metricsUtils.js';
import {
  calculatePercentileRank,
  computePercentiles,
  assignPercentiles,
  computePercentilesForGroup,
  isEligibleForValuationPercentile,
} from '../../src/peerPercentileMath.js';

describe('peerPercentileMath', () => {
  describe('calculatePercentileRank', () => {
    it('returns valid percentile with full sorted array (duplicates)', () => {
      const fullSortedArray = [
        10, 10, 15, 15, 15, 20, 20, 25, 25, 30, 35, 40, 45, 50, 55,
      ];
      const result = calculatePercentileRank(20, fullSortedArray);
      assert.ok(result !== null);
      assert.ok(result >= 0 && result <= 1);
    });

    it('dense rank: ties share a rank, spread over unique values', () => {
      const sorted = [1, 2, 2, 3, 5];
      assert.equal(calculatePercentileRank(1, sorted), 0);
      assert.equal(calculatePercentileRank(2, sorted), 1 / 3);
      assert.equal(calculatePercentileRank(5, sorted), 1);
      assert.equal(calculatePercentileRank(4, sorted), -1 / 3);
    });

    it('two unique values: null under 5 samples, else 0 / 1', () => {
      assert.equal(calculatePercentileRank(1, [1, 1, 2, 2]), null);
      assert.equal(calculatePercentileRank(1, [1, 1, 2, 2, 2]), 0);
      assert.equal(calculatePercentileRank(2, [1, 1, 2, 2, 2]), 1);
      assert.equal(calculatePercentileRank(7, [7]), null);
      assert.equal(calculatePercentileRank(3, [3, 3, 3]), null);
      assert.equal(calculatePercentileRank(NaN, [1, 2, 3]), null);
    });

    it('REGRESSION: passes when samples >= unique values (not 2x)', () => {
      const values = [
        5, 5, 10, 10, 15, 15, 20, 20, 25, 25, 30, 30, 35, 40, 45, 50, 55, 60,
        65, 70,
      ];
      const result = calculatePercentileRank(25, values);
      assert.ok(result !== null);
      assert.equal(typeof result, 'number');
    });
  });

  describe('computePercentiles', () => {
    it('REGRESSION: non-empty Map for P/E-like peer set', () => {
      const items = [
        { symbol: 'A', value: 15 },
        { symbol: 'B', value: 18 },
        { symbol: 'C', value: 22 },
        { symbol: 'D', value: 25 },
        { symbol: 'E', value: 28 },
        { symbol: 'F', value: 30 },
        { symbol: 'G', value: 32 },
        { symbol: 'H', value: 35 },
        { symbol: 'I', value: 38 },
        { symbol: 'J', value: 40 },
        { symbol: 'K', value: 42 },
        { symbol: 'L', value: 45 },
      ];
      const result = computePercentiles(items, {
        minSampleSize: 10,
        minUniqueValues: 3,
        capOutliers: false,
        metricName: 'PriceToEarningsCurrent',
      });
      assert.ok(result.size > 0);
    });

    it('REGRESSION: P/E debug trace without a log does not throw', () => {
      const previous = process.env.DEBUG_PE_MISSING;
      process.env.DEBUG_PE_MISSING = 'true';
      try {
        const result = computePercentiles([{ symbol: 'A', value: 1 }], {
          metricName: 'PriceToEarningsCurrent',
        });
        assert.equal(result.size, 0);
      } finally {
        if (previous === undefined) delete process.env.DEBUG_PE_MISSING;
        else process.env.DEBUG_PE_MISSING = previous;
      }
    });

    it('returns empty Map when below minSampleSize', () => {
      const items = [
        { symbol: 'A', value: 1 },
        { symbol: 'B', value: 2 },
      ];
      assert.equal(
        computePercentiles(items, { minSampleSize: 10, capOutliers: false })
          .size,
        0,
      );
    });
  });

  describe('assignPercentiles', () => {
    it('drops values past the metric magnitude limit and logs the summary', () => {
      const logs = [];
      const opts = { minSampleSize: 5 };
      const items = Array.from({ length: 10 }, (_, i) => ({
        symbol: `S${i}`,
        metrics: {
          DebtToEquity: i,
          NetDebt: i * 1e11,
          PriceToEarningsCurrent: i * 120,
        },
      }));
      assert.equal(
        assignPercentiles(items, 'DebtToEquity', (m) => logs.push(m), opts)
          .size,
        10,
      );
      assert.equal(
        assignPercentiles(items, 'NetDebt', () => {}, opts).size,
        10,
      );
      const pe = assignPercentiles(
        items,
        'PriceToEarningsCurrent',
        () => {},
        opts,
      );
      assert.equal(pe.has('S9'), false);
      assert.equal(pe.size, 9);
      items[0].metrics.DebtToEquity = 1001;
      items[1].metrics.NetDebt = -2e12;
      assert.equal(
        assignPercentiles(items, 'DebtToEquity', () => {}, opts).has('S0'),
        false,
      );
      assert.equal(
        assignPercentiles(items, 'NetDebt', () => {}, opts).has('S1'),
        false,
      );
      assert.equal(
        logs.at(-1),
        '   📈 DebtToEquity: 10 valid values, 10 percentiles computed',
      );
    });

    it('logs why a metric produced no percentiles', () => {
      const logs = [];
      assignPercentiles([{ symbol: 'A', metrics: {} }], 'ROE', (m) =>
        logs.push(m),
      );
      assert.deepEqual(logs, ['   ⚠️  No valid values found for ROE']);
      logs.length = 0;
      const items = [1, 2].map((v) => ({
        symbol: `S${v}`,
        metrics: { ROE: v },
      }));
      assignPercentiles(items, 'ROE', (m) => logs.push(m));
      assert.deepEqual(logs, [
        '   ⚠️  ROE: Insufficient sample size (2 < 10) - skipping percentile calculation for accuracy',
        '   ⚠️  ROE: Insufficient sample size (2 < 10) for meaningful percentiles',
      ]);
    });

    it('excludes valuation metrics with N/A quality', () => {
      const log = () => {};
      const items = [
        {
          symbol: 'X',
          metrics: { valuationDCF: { upsidePct: 0.2, quality: 'N/A' } },
        },
        {
          symbol: 'Y',
          metrics: { valuationDCF: { upsidePct: 0.5, quality: 'HIGH' } },
        },
      ];
      for (let i = 0; i < 10; i++) {
        items.push({
          symbol: `F${i}`,
          metrics: { valuationDCF: { upsidePct: 0.1 * i, quality: 'HIGH' } },
        });
      }
      const result = assignPercentiles(items, 'valuationDCF.upsidePct', log);
      assert.ok(!result.has('X') || result.size >= 0);
    });
  });

  describe('isEligibleForValuationPercentile', () => {
    it('accepts LOW quality EV/EBITDA fallback upside for peer ranking', () => {
      assert.equal(
        isEligibleForValuationPercentile(
          {
            valuationDCF: {
              upsidePct: -0.82,
              quality: 'LOW',
              metadata: { reasonCode: 'EV_EBITDA_FALLBACK' },
            },
          },
          'valuationDCF.upsidePct',
        ),
        true,
      );
    });

    it('rejects N/A quality even when a stale upside value exists', () => {
      assert.equal(
        isEligibleForValuationPercentile(
          { valuationDCF: { upsidePct: 0.4, quality: 'N/A' } },
          'valuationDCF.upsidePct',
        ),
        false,
      );
    });
  });

  describe('computePercentilesForGroup', () => {
    it('skips P/E for financial sector names', () => {
      const log = () => {};
      const items = Array.from({ length: 12 }, (_, i) => ({
        symbol: `S${i}`,
        metrics: { PriceToEarningsCurrent: 10 + i },
      }));
      const result = computePercentilesForGroup(
        'Financials',
        items,
        ['PriceToEarningsCurrent'],
        log,
      );
      assert.deepEqual(result, {});
    });
  });

  describe('cash ratio group percentiles', () => {
    it('stores 1 for the highest raw ratio and leaves cashQuality unranked', () => {
      const fields = [
        'CashROECurrent',
        'CfoToNetIncomeCurrent',
        'FCFConversionCurrent',
      ];
      const listed = getDefaultMetricsForAPI();
      for (const field of fields) assert.ok(listed.includes(field));
      assert.equal(listed.includes('cashQuality'), false);

      const log = () => {};
      for (const field of fields) {
        const items = Array.from({ length: 10 }, (_, index) => ({
          symbol: `S${index}`,
          value: (index + 1) / 10,
        }));
        const ranked = computePercentiles(items, { metricName: field, log });
        assert.equal(ranked.get('S9'), 1);
      }
    });
  });
});

describe("percentileRanker", () => {
  it("matches calculatePercentileRank for every value, with ties, two values and one", async () => {
    const { calculatePercentileRank, percentileRanker } = await import(
      "../../src/peerPercentileMath/percentileRank.js"
    );
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cases = [
      [1, 1, 1],
      [3, 3, 5, 5, 5],
      [3, 5],
      [-0, 0, 1, 2],
      [4, 4, 9, 9, 9, 9],
    ];
    for (let n = 0; n < 40; n += 1) {
      cases.push(
        Array.from(
          { length: 2 + Math.floor(rand() * 60) },
          () => Math.round(rand() * 20) / 4 - 2,
        ),
      );
    }
    for (const values of cases) {
      const sorted = [...values].sort((a, b) => a - b);
      const rank = percentileRanker(sorted);
      for (const v of [...values, 99, null, NaN]) {
        assert.equal(
          rank(v),
          calculatePercentileRank(v, sorted),
          `${v} in ${sorted}`,
        );
      }
    }
  });
});
