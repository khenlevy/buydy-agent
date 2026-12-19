import { requestContextStorage } from "./alsStore.js";

/**
 * @returns {Map<symbol | string, unknown>|undefined}
 */
export function getStore() {
  return requestContextStorage.getStore();
}

/**
 * @template T
 * @param {Map<symbol | string, unknown>} initialStore
 * @param {() => T} fn
 * @returns {T}
 */
export function runWithRequestContext(initialStore, fn) {
  return requestContextStorage.run(initialStore, fn);
}

/**
 * @param {symbol | string} key
 * @returns {unknown}
 */
export function getContextValue(key) {
  return getStore()?.get(key);
}

/**
 * @param {symbol | string} key
 * @param {unknown} value
 */
export function setContextValue(key, value) {
  const store = getStore();
  if (!store) {
    throw new Error(
      "setContextValue: no AsyncLocalStorage request context (did you mount createRequestContextMiddleware?)"
    );
  }
  store.set(key, value);
}
