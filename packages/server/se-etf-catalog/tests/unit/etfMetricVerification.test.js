import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { verifyMetricResults } from '../../src/metrics/etfMetricVerification.js';
import { valuesEqualWithinTolerance } from '../../src/metrics/etfMetricCompare.js';
import { annualizedVolatility, sharpeRatioAnnualized } from '../../src/metrics/etfReturnMath.js';

describe('etfMetricCompare', () => {
  it('valuesEqualWithinTolerance accepts near-identical decimals', () => {
    assert.equal(valuesEqualWithinTolerance(0.225, 0.22500001, { relativeTolerance: 1e-4 }), true);
  });

  it('valuesEqualWithinTolerance rejects mismatched values', () => {
    assert.equal(valuesEqualWithinTolerance(0.01, 0.02, { relativeTolerance: 1e-4 }), false);
  });
});

describe('etfMetricVerification', () => {
  it('passes when canonical and provider expense ratio match', () => {
    const results = [
      { metricId: 'NET_EXPENSE_RATIO', value: 0.000945, nullReason: null },
      { metricId: 'provider:etfExpenseRatio', value: 0.000945, nullReason: null },
    ];
    const violations = verifyMetricResults(results, { symbol: 'SPY.US' });
    assert.equal(violations.filter((v) => v.kind === 'duplicate_pair').length, 0);
  });

  it('flags duplicate-pair mismatch', () => {
    const results = [
      { metricId: 'NET_EXPENSE_RATIO', value: 0.01, nullReason: null },
      { metricId: 'provider:etfExpenseRatio', value: 0.02, nullReason: null },
    ];
    const violations = verifyMetricResults(results, { symbol: 'SPY.US' });
    assert.ok(violations.some((v) => v.ruleId === 'expense_ratio_canonical_provider'));
  });

  it('flags dependency when sharpe present but volatility missing', () => {
    const results = [
      { metricId: 'SHARPE_RATIO', value: 1.2, nullReason: null },
      { metricId: 'ANNUALIZED_VOLATILITY', value: null, nullReason: 'MISSING_INPUT' },
    ];
    const violations = verifyMetricResults(results, { symbol: 'SPY.US' });
    assert.ok(violations.some((v) => v.ruleId === 'sharpe_requires_volatility'));
  });

  it('passes calmar dependency when maximum drawdown is present', () => {
    const results = [
      { metricId: 'CALMAR_RATIO', value: 0.85, nullReason: null },
      { metricId: 'MAXIMUM_DRAWDOWN', value: 0.22, nullReason: null },
    ];
    const violations = verifyMetricResults(results, { symbol: 'SPY.US' });
    assert.equal(
      violations.filter((v) => v.ruleId === 'calmar_requires_drawdown').length,
      0
    );
  });

  it('flags calmar dependency when maximum drawdown is missing', () => {
    const results = [
      { metricId: 'CALMAR_RATIO', value: 0.85, nullReason: null },
      { metricId: 'MAXIMUM_DRAWDOWN', value: null, nullReason: 'INSUFFICIENT_HISTORY' },
    ];
    const violations = verifyMetricResults(results, { symbol: 'SPY.US' });
    assert.ok(violations.some((v) => v.ruleId === 'calmar_requires_drawdown'));
  });
});

describe('etfReturnMath', () => {
  it('computes volatility and sharpe from daily returns', () => {
    const returns = [0.01, -0.005, 0.008, 0.002, -0.001, 0.004, 0.003];
    const vol = annualizedVolatility(returns);
    const sharpe = sharpeRatioAnnualized(returns, 0);
    assert.ok(vol != null && vol > 0);
    assert.ok(sharpe != null && Number.isFinite(sharpe));
  });
});
