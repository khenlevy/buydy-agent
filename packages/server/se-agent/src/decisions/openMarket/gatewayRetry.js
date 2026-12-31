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
 * Retry a place call when the gateway returns 503 before the order was sent. Other errors are not
 * retried. An order already sent (`error.orderSent`) is not sent again: the repeat was always
 * blocked by the duplicate-order guard, and that block hid IBKR's own answer (all 13 US and
 * Toronto orders of 2026-12-14 and 2026-12-16).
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
      const orderSent = error?.orderSent === true;
      const retry = !orderSent && attempt < attempts;
      logger?.business?.("[agent] order-gateway-503", {
        action: "orderGateway503",
        reason: orderSent ? "gateway_503_after_send" : "gateway_503",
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
