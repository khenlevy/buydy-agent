import { BROKER_HALT_REASONS, SESSION_RETRY_MS } from "./loopConstants.js";

/** 401/403/429 or an IBKR session / rate-limit code: stop calling the broker for a while. */
export function isSessionOrRateLimitHaltError(error) {
  const code = String(error?.code || "");
  const status = Number(error?.statusCode);
  if (status === 401 || status === 403 || status === 429) return true;
  return /IBKR_(UNAUTHORIZED|SESSION_LOGGED_OUT|RATE_LIMIT|COMPETING_SESSION)/i.test(code);
}

/** A result reason that waits for the broker session (placement off, account or broker down). */
export function sessionRetryReason(reason) {
  return reason === "placement_disabled" || BROKER_HALT_REASONS.has(reason);
}

/** Halt broker calls for this pass and for the session retry window. */
export function noteBrokerHalt(market) {
  market.brokerHaltedThisPass = true;
  market.brokerHaltUntil = Date.now() + SESSION_RETRY_MS;
}

/** True while a timed broker halt is still running. */
export function brokerHaltActive(market) {
  return market.brokerHaltedThisPass && Date.now() < market.brokerHaltUntil;
}
