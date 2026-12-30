import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openExchangesByClose } from '@buydy/iso-opening-hours';
import { indexExchangeKeys, loadOpportunityIndex } from '../../src/opportunityIndex.js';

const TOKYO_OPEN = new Date('2026-11-30T05:30:00.000Z');

function memoryReader(docs) {
  return {
    async readOpportunityIndex(exchanges) {
      const keys = new Set((exchanges || []).map((key) => String(key).toUpperCase()));
      return docs.filter((doc) => keys.has(String(doc.exchange || '').toUpperCase()));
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
      memoryReader([
        { symbol: '7203.T', assetType: 'STOCK', exchange: 'T', rankScore: 1 },
        { symbol: '005930.KO', assetType: 'STOCK', exchange: 'KO', rankScore: 2 },
        { symbol: 'AAA.US', assetType: 'STOCK', exchange: 'US', rankScore: 9 },
      ]),
      TOKYO_OPEN,
    );
    // Seoul closes the same minute as Tokyo, so both load; the US (closed) does not.
    assert.deepEqual(
      loaded.map((row) => row.symbol).sort(),
      ['005930.KO', '7203.T'],
    );
  });
});
