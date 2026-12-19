import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_SEO_KIND,
  APP_SEO_ROBOTS,
  APP_SEO_STOCK_MIN_SECTOR_PERCENTILES,
  APP_SEO_STOCK_PERCENTILE_FIELDS,
  appEtfPath,
  classifyAppSeoPath,
  countStockSectorPercentiles,
  invertPercentileWhenLowerIsBetter,
  isStockSeoIndexable,
  slugifyHeatmapGroupName,
} from '../../src/index.js';

test('ticker, ETF and heatmap routes are indexed with a normalized canonical', () => {
  assert.deepEqual(classifyAppSeoPath('/stock/aapl.us/'), {
    kind: APP_SEO_KIND.STOCK,
    canonicalPath: '/stock/AAPL.US',
    robots: APP_SEO_ROBOTS.INDEX,
    hasQuery: false,
    dataDecidesIndexing: true,
    param: 'AAPL.US',
  });
  const etf = classifyAppSeoPath('/etf/schd.us');
  assert.equal(etf.canonicalPath, '/etf/SCHD');
  assert.equal(etf.param, 'SCHD');
  assert.equal(appEtfPath('SCHD.US'), '/etf/SCHD');
  const group = classifyAppSeoPath('/heatmaps/software-application');
  assert.equal(group.kind, APP_SEO_KIND.HEATMAP_GROUP);
  assert.equal(group.param, 'software-application');
  assert.equal(
    classifyAppSeoPath('/heatmaps/Technology').kind,
    APP_SEO_KIND.PRIVATE,
  );
});

test('query strings are filter states: noindex, follow, canonical to the bare path', () => {
  const r = classifyAppSeoPath('/etf-screener', '?pe_pct=20&sort=desc');
  assert.equal(r.kind, APP_SEO_KIND.BASE);
  assert.equal(r.robots, APP_SEO_ROBOTS.NOINDEX_FOLLOW);
  assert.equal(r.canonicalPath, '/etf-screener');
  assert.equal(
    classifyAppSeoPath('/stock/AAPL.US', '?x=1').dataDecidesIndexing,
    false,
  );
  assert.equal(
    classifyAppSeoPath('/heatmap', '?').robots,
    APP_SEO_ROBOTS.INDEX,
  );
});

test('auth, account and admin views are noindex, nofollow', () => {
  for (const p of [
    '/login',
    '/register',
    '/billing/success',
    '/email/unsubscribe',
    '/notifications',
    '/users',
    '/jobs/history/x',
    '/large-cap',
  ]) {
    const r = classifyAppSeoPath(p);
    assert.equal(r.kind, APP_SEO_KIND.PRIVATE, p);
    assert.equal(r.robots, APP_SEO_ROBOTS.NOINDEX_NOFOLLOW, p);
  }
});

test('heatmap slugs are stable', () => {
  assert.equal(
    slugifyHeatmapGroupName('Consumer Cyclical'),
    'consumer-cyclical',
  );
  assert.equal(
    slugifyHeatmapGroupName('Software - Application'),
    'software-application',
  );
  assert.equal(slugifyHeatmapGroupName('Oil & Gas E&P'), 'oil-and-gas-e-and-p');
  assert.equal(slugifyHeatmapGroupName('  '), '');
});

test('sparse tickers are not indexable', () => {
  const full = {};
  for (const f of APP_SEO_STOCK_PERCENTILE_FIELDS.slice(
    0,
    APP_SEO_STOCK_MIN_SECTOR_PERCENTILES,
  )) {
    if (f.includes('.')) {
      const [a, b] = f.split('.');
      full[a] = { ...(full[a] || {}), [b]: 0.5 };
    } else full[f] = 0.5;
  }
  assert.equal(
    countStockSectorPercentiles(full),
    APP_SEO_STOCK_MIN_SECTOR_PERCENTILES,
  );
  assert.equal(
    isStockSeoIndexable({ sector: 'Technology', sectorPercentiles: full }),
    true,
  );
  assert.equal(
    isStockSeoIndexable({ sector: 'Unknown', sectorPercentiles: full }),
    false,
  );
  const sparse = { ...full };
  delete sparse[Object.keys(sparse)[0]];
  assert.equal(
    isStockSeoIndexable({ sector: 'Technology', sectorPercentiles: sparse }),
    false,
  );
  assert.equal(
    countStockSectorPercentiles({
      PriceChange1Y: Number.NaN,
      cashQuality: 0.5,
    }),
    0,
  );
});

test('invertPercentileWhenLowerIsBetter', () => {
  assert.equal(invertPercentileWhenLowerIsBetter(0.2, true), 0.8);
  assert.equal(invertPercentileWhenLowerIsBetter(0.2, false), 0.2);
  assert.equal(invertPercentileWhenLowerIsBetter(null, true), null);
});
