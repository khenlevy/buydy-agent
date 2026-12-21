import { createDbMarketReader } from '@buydy/se-agent';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openExchangesByClose } from '@buydy/iso-opening-hours';
import { indexExchangeKeys, loadOpportunityIndex } from '../../src/opportunityIndex.js';

const TOKYO_OPEN = new Date('2026-11-30T05:30:00.000Z');

function memoryDb(docs) {
  return {
    collection() {
      return {
        find(query) {
          const exchanges = query?.exchange?.$in || [];
          let rows = docs.filter((doc) => {
            if (query.assetType && doc.assetType !== query.assetType) return false;
            if (query.archetype && doc.archetype !== query.archetype) return false;
            if (query.buyBarEligible != null && doc.buyBarEligible !== query.buyBarEligible) {
              return false;
            }
            if (exchanges.length && !exchanges.includes(doc.exchange)) return false;
            return true;
          });
          return {
            sort() {
              return this;
            },
            limit(n) {
              rows = rows.slice(0, n);
              return this;
            },
            toArray: async () => rows,
          };
        },
      };
    },
  };
}

describe('opportunity index exchange keys', () => {
  it('loads Japan rows stored as T when the session code is TSE', async () => {
    // Tokyo and Seoul both close 15:30 local (06:30 UTC) since TSE's 2024-11-05 extension.
    const venue = openExchangesByClose(TOKYO_OPEN).find((v) => v.exchangeCode === 'TSE');
    assert.ok(venue);
    const keys = indexExchangeKeys(venue);
    assert.ok(keys.includes('T'));
    assert.ok(keys.includes('TSE'));
    const loaded = await loadOpportunityIndex(
      createDbMarketReader(memoryDb([
        { symbol: '7203.T', assetType: 'STOCK', exchange: 'T', rankScore: 1 },
        { symbol: '005930.KO', assetType: 'STOCK', exchange: 'KO', rankScore: 2 },
        { symbol: 'AAA.US', assetType: 'STOCK', exchange: 'US', rankScore: 9 },
      ])),
      TOKYO_OPEN,
    );
    // Seoul closes the same minute as Tokyo, so both load; the US (closed) does not.
    assert.deepEqual(
      loaded.map((row) => row.symbol).sort(),
      ['005930.KO', '7203.T'],
    );
  });
});
