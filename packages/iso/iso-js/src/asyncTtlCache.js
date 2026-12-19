/**
 * Small in-memory cache for async loaders: one shared promise per key, kept
 * for `ttlMs`. Concurrent callers share the same in-flight load; a failed load
 * is dropped so the next call retries.
 *
 * @param {{ ttlMs: number, maxEntries?: number, now?: () => number }} options
 */
export function createAsyncTtlCache({
  ttlMs,
  maxEntries = 50,
  now = Date.now,
}) {
  /** @type {Map<string, { promise: Promise<unknown>, savedAt: number }>} */
  const entries = new Map();

  function prune() {
    const t = now();
    for (const [key, entry] of entries) {
      if (t - entry.savedAt > ttlMs) entries.delete(key);
    }
    while (entries.size > maxEntries)
      entries.delete(entries.keys().next().value);
  }

  /**
   * @template T
   * @param {string} key
   * @param {() => Promise<T>} load
   * @returns {Promise<T>}
   */
  function get(key, load) {
    prune();
    const hit = entries.get(key);
    if (hit) return /** @type {Promise<T>} */ (hit.promise);
    const promise = Promise.resolve().then(load);
    entries.set(key, { promise, savedAt: now() });
    prune();
    promise.catch(() => {
      if (entries.get(key)?.promise === promise) entries.delete(key);
    });
    return promise;
  }

  return {
    get,
    clear: () => entries.clear(),
    get size() {
      return entries.size;
    },
  };
}
