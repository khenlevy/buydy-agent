import { requestContextStorage } from "../alsStore.js";

/**
 * Express middleware: wraps each request in {@link AsyncLocalStorage#run} with a fresh {@link Map}.
 * Must run after body parsers and before auth that populates context.
 * @returns {import('express').RequestHandler}
 */
export function createRequestContextMiddleware() {
  return (req, res, next) => {
    requestContextStorage.run(new Map(), () => {
      next();
    });
  };
}
