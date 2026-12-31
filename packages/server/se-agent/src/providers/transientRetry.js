import { exponentialBackoffMs, isRetryableHttpStatus } from "@buydy/iso-js";
import logger from "@buydy/se-logger";

/** Two retries: 500 ms, then 1 s. A read still failing after that is reported. */
const MAX_RETRIES = 2;
const RETRY_BASE_MS = 500;
const TRANSIENT_REASON = new Set(["api_unavailable", "api_timeout"]);

/** A failure a repeat of the same read can cure. A 4xx refusal is not one. */
export function isTransientApiError(error) {
  if (error?.statusCode != null) return isRetryableHttpStatus(error.statusCode);
  return TRANSIENT_REASON.has(error?.reason);
}

/**
 * Run one read, repeating it after a transient API failure. Reads only: an order is never sent
 * through here.
 *
 * @template T
 * @param {() => Promise<T>} read
 * @param {{ route: string, symbol?: string|null, sleep: (ms: number) => Promise<unknown> }} meta
 * @returns {Promise<T>}
 */
export async function readWithRetry(read, { route, symbol = null, sleep }) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await read();
      if (attempt > 0) {
        logger.business("[agent] api read recovered", {
          action: "agentApiReadRecovered",
          reason: "retry_succeeded",
          route,
          symbol,
          attempts: attempt + 1,
        });
      }
      return result;
    } catch (error) {
      if (attempt >= MAX_RETRIES || !isTransientApiError(error)) throw error;
      const delayMs = exponentialBackoffMs(attempt, { baseMs: RETRY_BASE_MS });
      logger.warn("[agent] api read failed, retrying", {
        action: "agentApiReadRetry",
        reason: error.reason || "http_status",
        route,
        symbol,
        statusCode: error.statusCode ?? null,
        attempt: attempt + 1,
        nextAttemptMs: delayMs,
      });
      await sleep(delayMs);
    }
  }
}

/** Longest wait for a rate-limit window; the API counts per minute. */
const RATE_LIMIT_MAX_WAIT_MS = 61_000;

/**
 * One state request. A rate-limited one (429) waits out the window the API names and is sent
 * again, since a refused request changed nothing. Any other transient failure is repeated as
 * `readWithRetry` does, unless `onceOnly`.
 *
 * @template T
 * @param {() => Promise<T>} send
 * @param {{ route: string, onceOnly?: boolean, sleep: (ms: number) => Promise<unknown> }} meta
 * @returns {Promise<T>}
 */
export async function requestWithRetry(send, { route, onceOnly = false, sleep }) {
  const sendPastRateLimit = async () => {
    try {
      return await send();
    } catch (error) {
      if (error?.statusCode !== 429) throw error;
      const waitMs = Math.min((error.retryAfterSeconds || 60) * 1000, RATE_LIMIT_MAX_WAIT_MS);
      logger.warn("[agent] api rate limit reached, waiting", {
        action: "agentApiRateLimited",
        reason: "http_429",
        route,
        nextAttemptMs: waitMs,
      });
      await sleep(waitMs);
      return send();
    }
  };
  if (onceOnly) return sendPastRateLimit();
  return readWithRetry(sendPastRateLimit, { route, sleep });
}
