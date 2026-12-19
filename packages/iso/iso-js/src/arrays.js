/**
 * Pure array helpers (no domain).
 */

/**
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
export function uniquePreserveOrder(arr) {
  const seen = new Set();
  const out = [];
  for (const x of arr) {
    if (seen.has(x)) continue;
    seen.add(x);
    out.push(x);
  }
  return out;
}

/**
 * @template T
 * @param {T[]} arr
 * @param {(item: T) => string} keyFn
 * @returns {Map<string, T[]>}
 */
export function groupByKey(arr, keyFn) {
  const map = new Map();
  for (const item of arr) {
    const k = keyFn(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

/**
 * Run async handlers over items with bounded concurrency.
 * @template T
 * @template R
 * @param {T[]} items
 * @param {(item: T) => Promise<R>} handler
 * @param {number} [concurrency]
 * @returns {Promise<R[]>}
 */
export async function processInBatches(items, handler, concurrency = 2) {
  const results = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    const chunkResults = await Promise.all(chunk.map((item) => handler(item)));
    results.push(...chunkResults);
  }
  return results;
}
