import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEtfMatchContext,
  evaluateMatchRule,
  expandExcludeLabelIds,
  getLabelTaxonomyWithCounts,
  parseLabelsParam,
} from '../../src/labels/etfLabelEngine.js';

describe('etfLabelEngine units', () => {
  it('buildEtfMatchContext reads object/number weights and gates duration on bond holdings', () => {
    const ctx = buildEtfMatchContext({
      symbol: 'BND',
      fundamentals: {
        General: { Category: ' Intermediate Core Bond ', Name: 'Total Bond' },
        ETF_Data: {
          Yield: '3.1',
          World_Regions: { 'North America': { 'Equity_%': '90.5' }, Japan: '' },
          Sector_Weights: { Technology: { 'Net_Assets_%': 12 } },
          Asset_Allocation: { Bond: { 'Net_Assets_%': '95' }, Cash: { 'Fund_%': 'x' } },
          Market_Capitalisation: { Mega: '40' },
          Fixed_Income: { EffectiveDuration: { 'Fund_%': '6.2' } },
        },
      },
    });
    assert.equal(ctx.etfCategory, 'Intermediate Core Bond');
    assert.equal(ctx.dividendYield, 3.1);
    assert.equal(ctx.etfNorthAmericaWeight, 90.5);
    assert.equal(ctx.etfJapanWeight, null);
    assert.equal(ctx.etfTechnologyWeight, 12);
    assert.equal(ctx.etfBondNetAssets, 95);
    assert.equal(ctx.etfCashNetAssets, null);
    assert.equal(ctx.etfMegaCapWeight, 40);
    assert.equal(ctx.etfEffectiveDuration, 6.2);
    assert.equal(ctx.listingExchange, 'US');
    assert.equal(ctx.symbol, 'BND');
    const noBonds = buildEtfMatchContext({ ETF_Data: { Fixed_Income: { EffectiveDuration: 5 } } });
    assert.equal(noBonds.etfEffectiveDuration, null);
  });

  it('evaluateMatchRule value operators', () => {
    const ctx = { a: 'Large Blend', n: '12', x: null };
    const t = (op, value, field = 'a') => evaluateMatchRule({ field, op, value }, ctx);
    assert.equal(t('eq', 'large blend'), true);
    assert.equal(t('eq', 12, 'n'), true);
    assert.equal(t('eq', null), false);
    assert.equal(t('contains', 'BLEND'), true);
    assert.equal(t('contains', 'x', 'x'), false);
    assert.equal(t('gte', 12, 'n'), true);
    assert.equal(t('gt', 12, 'n'), false);
    assert.equal(t('lt', '13', 'n'), true);
    assert.equal(t('lte', 'abc', 'n'), false);
    assert.equal(t('in', [1, '12'], 'n'), true);
    assert.equal(t('in', ['12.0'], 'n'), true);
    assert.equal(t('in', '12', 'n'), false);
    assert.equal(t('bogus', 1), false);
    assert.equal(t('constructor', 1), false);
    assert.equal(evaluateMatchRule({ op: 'eq', value: 1 }, ctx), false);
  });

  it('expandExcludeLabelIds adds implied tags; parseLabelsParam trims and resolves', () => {
    const expanded = expandExcludeLabelIds(['leveraged', 'crypto']);
    for (const id of ['leveraged', 'inverse', 'crypto', 'bitcoin', 'ethereum', 'blockchain']) {
      assert.ok(expanded.includes(id), id);
    }
    assert.deepEqual(parseLabelsParam(' us , nope'), parseLabelsParam('us'));
    assert.deepEqual(parseLabelsParam(''), []);
    assert.deepEqual(parseLabelsParam(5), []);
  });

  it('getLabelTaxonomyWithCounts ranks featured by count then popularity (max 28)', () => {
    const base = getLabelTaxonomyWithCounts();
    const someFeatured = base.featured[base.featured.length - 1];
    const view = getLabelTaxonomyWithCounts({ [someFeatured.id]: 999 });
    assert.equal(view.featured[0].id, someFeatured.id);
    assert.equal(view.featured[0].count, 999);
    assert.ok(view.featured.length <= 28);
    assert.equal(typeof view.featured[0].groupId, 'string');
  });
});
