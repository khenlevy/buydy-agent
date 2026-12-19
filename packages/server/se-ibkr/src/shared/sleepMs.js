/**
 * Resolves after `ms`. A zero, negative or non-numeric delay resolves on the
 * current microtask queue (no timer), which tests with zero delays rely on.
 *
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function sleepMs(ms) {
  if (!(ms > 0)) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
