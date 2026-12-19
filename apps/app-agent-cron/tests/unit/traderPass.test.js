import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prepCacheCovers } from '../../src/prepareUpcomingMarkets.js';
import { readBook, writePicks } from '../../src/picksFile.js';
import { syncLiveBook } from '../../src/syncLiveBook.js';

describe('trader pass', () => {
  it('keeps a prep cache that already covers the opening markets', () => {
    const opensAt = new Date('2026-11-19T00:00:00.000Z');
    const entries = [{ exchange: 'AU', opensAt: '2026-11-19T00:00:23.731Z', symbols: ['BHP.AU'] }];
    assert.equal(
      prepCacheCovers(entries, [{ exchange: 'AU', opensAt: new Date('2026-11-19T00:00:57.910Z') }]),
      true,
    );
    assert.equal(prepCacheCovers(entries, [{ exchange: 'AU', opensAt }]), true);
    assert.equal(prepCacheCovers(entries, [{ exchange: 'KO', opensAt }]), false);
  });

  it('syncs a fill through the slate and drops the held name', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buydy-sync-'));
    writePicks(
      [
        { symbol: 'HAL.AS', score: 3 },
        { symbol: 'AAA.US', score: 1 },
      ],
      null,
      { dir, allowEmpty: true },
    );
    const synced = await syncLiveBook({
      dir,
      log: { business() {} },
      broker: {
        getPositions: async () => [{ symbol: 'HAL.AS', quantity: 265, avgPrice: 188 }],
        listOpenOrders: async () => [],
        getAccountSummary: async () => ({ netLiquidationUsd: 1_000_000 }),
      },
    });
    assert.equal(synced.accepted, true);
    assert.deepEqual(synced.heldSymbols, ['HAL.AS']);
    const book = readBook(dir);
    assert.equal(book.positions[0].symbol, 'HAL.AS');
    assert.equal(
      book.candidates.some((row) => row.symbol === 'HAL.AS'),
      false,
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the saved working orders when the order list cannot be read', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buydy-sync-'));
    const order = { symbol: 'MTS.AU', side: 'BUY', quantity: 10, limitPrice: 4.5 };
    const logs = [];
    const deps = (listOpenOrders) => ({
      dir,
      log: { business: (_message, meta) => logs.push(meta) },
      broker: {
        getPositions: async () => [{ symbol: 'HAL.AS', quantity: 265, avgPrice: 188 }],
        listOpenOrders,
        getAccountSummary: async () => ({ netLiquidationUsd: 1_000_000 }),
      },
    });
    await syncLiveBook(deps(async () => [order]));
    const saved = readBook(dir).orders;
    assert.equal(saved.length, 1);
    const synced = await syncLiveBook(
      deps(async () => {
        throw new Error('gateway 503');
      }),
    );
    assert.deepEqual(synced.workingSymbols, ['MTS.AU']);
    assert.deepEqual(readBook(dir).orders, saved);
    assert.equal(logs.at(-1).reason, 'open_orders_unreadable');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
