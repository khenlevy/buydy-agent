import { AsyncLocalStorage } from "node:async_hooks";

/** @type {AsyncLocalStorage<Map<symbol | string, unknown>>} */
export const requestContextStorage = new AsyncLocalStorage();
