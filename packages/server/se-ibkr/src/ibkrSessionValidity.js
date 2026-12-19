/** Tickle HTTP 200 is not a live login. SSO expiry and brokerage auth are separate. */
export const SSO_RENEW_BEFORE_MS = 5 * 60 * 1000;
export const SSO_BROWSER_BEFORE_MS = 2 * 60 * 1000;
/** Tickle again while the cookie is still authenticated. The gateway rolls `ssoExpires` forward after that tickle. */
export const SSO_TICKLE_SOON_MS = 90 * 1000;
/**
 * IBKR rolls `ssoExpires` back to ~10 minutes on a plain tickle only in the last second.
 * Schedule that tickle once the cookie is inside this window. Earlier reauthenticate calls do not extend it.
 */
export const SSO_ROLL_SCHEDULE_MS = 75 * 1000;
/** Land the tickle this long before the reported cookie death. */
export const SSO_ROLL_AHEAD_MS = 1_500;

/**
 * @param {{
 *   tickleStatus?: number|null,
 *   authenticated?: boolean,
 *   connected?: boolean,
 *   competing?: boolean,
 *   ssoExpires?: number|null,
 * }} read
 * @param {number} [nowMs]
 */
export function classifyIbkrTickle(read = {}, nowMs = Date.now()) {
  const tickleStatus = read.tickleStatus ?? null;
  const ssoExpiresMs = Number.isFinite(read.ssoExpires) ? read.ssoExpires : null;
  const ssoExpiresAt =
    ssoExpiresMs != null && ssoExpiresMs > 0 ? new Date(nowMs + ssoExpiresMs).toISOString() : null;
  const authenticated = read.authenticated === true;
  const connected = read.connected === true;
  const competing = read.competing === true;
  const base = {
    tickleStatus,
    authenticated,
    connected,
    competing,
    ssoExpiresMs,
    ssoExpiresAt,
    ordersAllowed: false,
    renew: false,
    phase: "unreachable",
  };

  if (tickleStatus == null) return base;
  if (tickleStatus === 429) return { ...base, phase: "rate_limited" };
  if (tickleStatus === 401 || tickleStatus === 403) return { ...base, phase: "sso_dead" };
  if (tickleStatus !== 200) return { ...base, phase: "rejected" };
  if (competing) return { ...base, phase: "competing" };
  if (!authenticated || !connected) {
    const placeholderExpiry = ssoExpiresMs === 3_600_000;
    const liveCookie = ssoExpiresMs != null && ssoExpiresMs > 0 && !placeholderExpiry;
    return {
      ...base,
      phase: liveCookie ? "brokerage_down" : "sso_dead",
      renew: liveCookie,
    };
  }
  // A live authenticated session stays ready while the clock counts down.
  // The keepalive schedules one plain tickle just before expiry. Reauthenticate
  // is for a bridge that is already down, not for this countdown.
  return { ...base, phase: "ready", ordersAllowed: true };
}

/**
 * Wait until the next tickle. A long cookie uses the normal interval.
 * Inside the last ~75s, wait until about 1.5s remain — that is when a tickle rolls the clock.
 *
 * @param {number|null|undefined} ssoExpires
 * @param {number} [healthyIntervalMs]
 */
export function nextSsoTickleDelayMs(ssoExpires, healthyIntervalMs = 60_000) {
  const expires = Number(ssoExpires);
  const healthy =
    Number.isFinite(healthyIntervalMs) && healthyIntervalMs > 0 ? healthyIntervalMs : 60_000;
  if (!Number.isFinite(expires) || expires <= 0) return healthy;
  if (expires > SSO_ROLL_SCHEDULE_MS) return healthy;
  if (expires <= SSO_ROLL_AHEAD_MS + 500) return 250;
  return expires - SSO_ROLL_AHEAD_MS;
}
