import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildEtfOpportunity, buildStockOpportunity } from '../../src/agentOpportunity.js';

const AS_OF = '2026-11-21T00:00:00.000Z';

function cashFromMetrics(metrics) {
  const cashRoe = metrics.CashROECurrent ?? null;
  const cfoToNetIncome = metrics.CfoToNetIncomeCurrent ?? null;
  const fcfConversion = metrics.FCFConversionCurrent ?? null;
  const ratios = [cashRoe, cfoToNetIncome, fcfConversion];
  const present = ratios.filter((value) => value != null);
  let quality = 'N/A';
  let reasonCode = 'MISSING_DATA';
  if (present.some((value) => value <= 0)) {
    quality = 'LOW';
    reasonCode = 'NON_POSITIVE_RATIO';
  } else if (ratios.every((value) => value != null && value > 0)) {
    quality = 'HIGH';
    reasonCode = null;
  }
  return { cashRoe, cfoToNetIncome, fcfConversion, quality, reasonCode };
}

function cleanStock(extra = {}) {
  const metrics = {
    valuationDCF: { quality: 'HIGH', upsidePct: 0.65 },
    valuationLynch: { upsidePct: 0.2 },
    CashROECurrent: 0.12,
    CfoToNetIncomeCurrent: 1.1,
    FCFConversionCurrent: 0.8,
    EarningsMissTrap: false,
    PostBeatPullbackScore: 0.42,
    ...extra,
  };
  if (!Object.prototype.hasOwnProperty.call(extra, 'cashQuality')) {
    metrics.cashQuality = cashFromMetrics(metrics);
  }
  return buildStockOpportunity({
    symbol: 'AAA.US',
    exchange: 'US',
    sector: 'Technology',
    industry: 'Software',
    asOf: AS_OF,
    sectorPct: {
      'valuationDCF.upsidePct': 0.8,
      'valuationLynch.upsidePct': 0.3,
      CashROECurrent: 0.6,
      CfoToNetIncomeCurrent: 0.7,
      FCFConversionCurrent: 0.5,
    },
    industryPct: {
      'valuationDCF.upsidePct': 0.7,
      'valuationLynch.upsidePct': 0.4,
      CashROECurrent: 0.55,
      CfoToNetIncomeCurrent: 0.65,
      FCFConversionCurrent: 0.45,
    },
    metrics,
  });
}

describe('agent opportunity index', () => {
  it('flattens DCF and Lynch into an eligible dossier', () => {
    const doc = cleanStock();
    assert.equal(doc.buyBarEligible, true);
    assert.equal(doc.archetype, 'POST_BEAT_PULLBACK');
    assert.equal(doc.rankScore, 0.42);
    assert.equal(doc.dossierLines[0], `asOf: ${AS_OF}`);
    assert.ok(doc.dossierLines.some((row) => row.startsWith('ValuationDCF_Upside: 0.65 |')));
    assert.ok(doc.dossierLines.some((row) => row.startsWith('ValuationLynch_Upside: 0.2 |')));
    assert.ok(doc.dossierLines.some((row) => row.includes('| PASS')));
    assert.equal(doc.timezoneWave, 'AMERICAS');
    assert.equal(doc.metricsAsOf, AS_OF);
    assert.equal(doc.duelPercentiles.sector.ValuationDCF_Upside, 0.8);
    assert.equal(doc.duelPercentiles.industry.ValuationLynch_Upside, 0.4);
    assert.ok(doc.missingDuelPercentiles.includes('EvToEbitdaCurrent'));
    assert.ok(doc.missingDuelPercentiles.includes('PriceToEarningsCurrent'));
  });

  it('keeps a missing cash ratio pending and ineligible', () => {
    const doc = cleanStock({ CashROECurrent: null });
    assert.equal(doc.buyBarEligible, false);
    assert.ok(doc.failedChecks.includes('CASH_QUALITY_NA'));
  });

  it('records a stored upside below 50% as a failed check', () => {
    const doc = cleanStock();
    const low = buildStockOpportunity({
      ...{
        symbol: 'AAA.US',
        exchange: 'US',
        asOf: AS_OF,
        metrics: {
          valuationDCF: { quality: 'HIGH', upsidePct: 0.4 },
          valuationLynch: { upsidePct: 0.2 },
          CashROECurrent: 0.12,
          CfoToNetIncomeCurrent: 1.1,
          FCFConversionCurrent: 0.8,
          cashQuality: {
            quality: 'HIGH',
            cashRoe: 0.12,
            cfoToNetIncome: 1.1,
            fcfConversion: 0.8,
            reasonCode: null,
          },
          EarningsMissTrap: false,
        },
      },
    });
    assert.equal(doc.buyBarEligible, true);
    assert.equal(low.buyBarEligible, false);
    assert.ok(low.failedChecks.includes('ValuationDCF_Upside'));
  });

  it('blocks an earnings-miss trap even when the five numbers pass', () => {
    const doc = cleanStock({
      EarningsMissTrap: true,
      PostBeatPullbackScore: null,
      PriceChange1W: -0.1,
      PlungeDislocationScore: 0.8,
    });
    assert.equal(doc.buyBarEligible, false);
    assert.ok(doc.failedChecks.includes('EarningsMissTrap'));
    assert.notEqual(doc.archetype, 'CONTAGION_PLUNGE');
  });

  it('qualifies only a liquid buyback fund', () => {
    const eligible = buildEtfOpportunity({
      symbol: 'PKW.US',
      exchange: 'US',
      labelId: 'buyback',
      buyback: true,
      liquidEligible: true,
      opportunityScore: 0.7,
      etfDuelVector: [0.8, 0.7, 0.6, 0.5, 0.4, 0.3],
      asOf: AS_OF,
    });
    assert.equal(eligible.buyBarEligible, true);
    assert.equal(eligible.archetype, 'BUYBACK_ETF_DISLOCATION');
    assert.equal(eligible.rankScore, 0.7);
    assert.equal(eligible.timezoneWave, 'AMERICAS');
    assert.deepEqual(eligible.etfDuelVector, [0.8, 0.7, 0.6, 0.5, 0.4, 0.3]);
    assert.ok(eligible.dossierLines.some((row) => row.includes('0.7')));

    const illiquid = buildEtfOpportunity({
      symbol: 'PKW.US',
      exchange: 'US',
      labelId: 'buyback',
      buyback: true,
      liquidEligible: false,
      opportunityScore: 0.7,
      asOf: AS_OF,
    });
    assert.equal(illiquid.buyBarEligible, false);
    assert.ok(illiquid.failedChecks.includes('etf_liquidity'));

    const other = buildEtfOpportunity({
      symbol: 'SPY.US',
      exchange: 'US',
      labelId: 'large-cap',
      buyback: false,
      liquidEligible: true,
      opportunityScore: 0.9,
      asOf: AS_OF,
    });
    assert.equal(other.buyBarEligible, false);
    assert.equal(other.archetype, null);
    assert.ok(other.failedChecks.includes('etf_label'));
  });
});
