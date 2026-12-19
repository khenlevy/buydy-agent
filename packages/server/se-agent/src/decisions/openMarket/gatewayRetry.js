import logger from "@buydy/se-logger";

const GATEWAY_503_BACKOFF_MS = Object.freeze([1000, 3000]);

/** True when the broker refused the call because the gateway returned 503. */
export function isGateway503(error) {
  const status = Number(error?.statusCode ?? error?.status);
  if (status === 503) return true;
  const message = String(error?.message || "");
  return /\b503\b/.test(message) || /service unavailable/i.test(message);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry a place call when the gateway returns 503. Other errors are not retried.
 *
 * @param {() => Promise<unknown>} place
 * @param {{ symbol?: string, side?: string }} meta
 */
export async function placeWithGateway503Retry(place, meta) {
  const attempts = GATEWAY_503_BACKOFF_MS.length + 1;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await place();
    } catch (error) {
      if (!isGateway503(error)) throw error;
      const retry = attempt < attempts;
      logger?.business?.("[agent] order-gateway-503", {
        symbol: meta.symbol || null,
        side: meta.side || null,
        attempt,
        attempts,
        retry,
        statusCode: 503,
        message: String(error?.message || "Service Unavailable"),
      });
      if (!retry) throw error;
      await sleep(GATEWAY_503_BACKOFF_MS[attempt - 1]);
    }
  }
}
