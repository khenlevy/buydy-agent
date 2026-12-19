import test from 'node:test';
import assert from 'node:assert/strict';
import { HEATMAP_MAX_PAGE_LIMIT, fetchHeatmapCursorPages } from '../../src/heatmapPaging.js';

/** Fake API: serves `universe` symbols in order, clamping like the real one. */
function fakeApi(universe) {
  const calls = [];
  return {
    calls,
    fetchPage: async ({ limit, after }) => {
      calls.push({ limit, after });
      const served = Math.min(limit, HEATMAP_MAX_PAGE_LIMIT);
      const start = after ? universe.indexOf(after) + 1 : 0;
      const companies = universe.slice(start, start + served).map((symbol) => ({ symbol }));
      return {
        companies,
        pagination: {
          ...(after ? {} : { total: universe.length }),
          hasMore: start + companies.length < universe.length,
        },
      };
    },
  };
}

const universe = Array.from({ length: 10_500 }, (_, i) => `S${String(i).padStart(6, '0')}.US`);

test('walks the whole universe in capped pages instead of one oversized request', async () => {
  const api = fakeApi(universe);
  const res = await fetchHeatmapCursorPages({ fetchPage: api.fetchPage, firstLimit: 1000 });
  assert.equal(res.companies.length, 10_500);
  assert.equal(res.total, 10_500);
  assert.ok(api.calls.every((c) => c.limit <= HEATMAP_MAX_PAGE_LIMIT));
  assert.deepEqual(
    api.calls.map((c) => c.limit),
    [1000, 4000, 4000, 1500],
  );
  assert.equal(api.calls[1].after, universe[999]);
});

test('maxPages 1 reads one page; maxRows stops early', async () => {
  const one = fakeApi(universe);
  const a = await fetchHeatmapCursorPages({ fetchPage: one.fetchPage, firstLimit: 25, maxPages: 1 });
  assert.equal(a.companies.length, 25);
  assert.equal(one.calls.length, 1);

  const capped = fakeApi(universe);
  const b = await fetchHeatmapCursorPages({ fetchPage: capped.fetchPage, maxRows: 5000 });
  assert.equal(b.companies.length, 5000);
  assert.deepEqual(
    capped.calls.map((c) => c.limit),
    [4000, 1000],
  );
});

test('stops when a page adds nothing new', async () => {
  let n = 0;
  const res = await fetchHeatmapCursorPages({
    fetchPage: async () => {
      n += 1;
      return { companies: [{ symbol: 'A.US' }], pagination: { hasMore: true } };
    },
  });
  assert.equal(res.companies.length, 1);
  assert.equal(n, 2);
});
