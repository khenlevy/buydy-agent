/** Short-lived read caches so bursts of agent reads do not hit IBKR pacing limits. */
export const READ_CACHE_TTL_MS = Object.freeze({
  summary: 3_000,
  positions: 3_000,
  openOrders: 5_500,
});

/**
 * @param {() => number} nowMs
 */
export function createReadCache(nowMs) {
  const entries = {
    summary: { at: 0, value: null },
    positions: { at: 0, value: null },
    openOrders: { at: 0, value: null },
  };

  /** Cached value when present and younger than its TTL, else null. */
  function get(key) {
    const entry = entries[key];
    if (entry.value && nowMs() - entry.at < READ_CACHE_TTL_MS[key]) return entry.value;
    return null;
  }

  function set(key, value) {
    entries[key] = { at: nowMs(), value };
    return value;
  }

  function invalidate(key) {
    entries[key] = { at: 0, value: null };
  }

  function invalidateAll() {
    for (const key of Object.keys(entries)) invalidate(key);
  }

  return { get, set, invalidate, invalidateAll };
}
