import { AsyncLocalStorage } from "node:async_hooks";

const store = new AsyncLocalStorage();

/**
 * Record one real Buydy hop made while a tool is running.
 * Hops outside a tool call are ignored.
 *
 * @param {{ kind: 'api' | 'db', method?: string, path?: string, status?: number | null, collection?: string, op?: string, ms?: number }} entry
 */
export function noteTraffic(entry) {
  const traffic = store.getStore();
  if (!traffic || traffic.length >= 8) return;
  traffic.push({
    kind: entry.kind === "db" ? "db" : "api",
    method: entry.method ? String(entry.method).toUpperCase() : null,
    path: entry.path ? String(entry.path).slice(0, 220) : null,
    status: Number.isFinite(Number(entry.status)) ? Number(entry.status) : null,
    collection: entry.collection ? String(entry.collection).slice(0, 80) : null,
    op: entry.op ? String(entry.op).slice(0, 24) : null,
    ms: Number.isFinite(Number(entry.ms)) ? Number(entry.ms) : null,
  });
}

/**
 * Run a tool body and return the Buydy hops it actually made.
 *
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<{ result: T, traffic: Array<object> }>}
 */
export async function collectTraffic(fn) {
  const traffic = [];
  try {
    const result = await store.run(traffic, fn);
    return { result, traffic: traffic.slice() };
  } catch (error) {
    if (error && typeof error === "object") error.buydyTraffic = traffic.slice();
    throw error;
  }
}
