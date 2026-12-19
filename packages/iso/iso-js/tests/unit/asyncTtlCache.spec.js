import { describe, it, expect } from 'vitest';
import { createAsyncTtlCache } from '../../src/asyncTtlCache.js';

describe('createAsyncTtlCache', () => {
  it('shares one load per key until the ttl passes', async () => {
    let t = 0;
    let calls = 0;
    const cache = createAsyncTtlCache({ ttlMs: 100, now: () => t });
    const load = async () => ++calls;

    const [a, b] = await Promise.all([cache.get('k', load), cache.get('k', load)]);
    expect([a, b]).toEqual([1, 1]);

    t = 100;
    expect(await cache.get('k', load)).toBe(1);
    t = 101;
    expect(await cache.get('k', load)).toBe(2);
  });

  it('drops a failed load so the next call retries', async () => {
    const cache = createAsyncTtlCache({ ttlMs: 1000 });
    await expect(cache.get('k', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await cache.get('k', async () => 'ok')).toBe('ok');
  });

  it('keeps at most maxEntries keys', async () => {
    const cache = createAsyncTtlCache({ ttlMs: 1000, maxEntries: 2 });
    await cache.get('a', async () => 1);
    await cache.get('b', async () => 2);
    await cache.get('c', async () => 3);
    await cache.get('d', async () => 4);
    expect(cache.size).toBe(2);
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
