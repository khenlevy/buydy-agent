/**
 * IBKR Official Web API & Client Portal Gateway Safety Constants
 * Sources:
 * - https://www.interactivebrokers.com/docs/web-api/v1/pacing-limitations
 * - https://www.interactivebrokers.com/docs/web-api/authentication/trading
 * - https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/place-order-reply-confirmation
 * - https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/suppressible-message-ids.md
 */

/** IBKR puts rate-limit violators into a 10–15m IP penalty box; repeat violations risk permanent block. */
export const IBKR_PENALTY_BOX_COOLDOWN_MS = 15 * 60 * 1000;

/** Never repeatedly hammer /iserver/auth/ssodh/init when connected:true, authenticated:false. */
export const IBKR_SSODH_INIT_COOLDOWN_MS = 30 * 60 * 1000;

/** Shorter ssodh/init retry while the browser SSO cookie is still alive. */
export const IBKR_SSODH_ACTIVE_SSO_RETRY_MS = 3 * 60 * 1000;

/** IBKR prescribes a 2-second wait immediately after POST /iserver/auth/ssodh/init before /iserver/* calls. */
export const IBKR_SSODH_POST_INIT_PAUSE_MS = 2_000;

/** Global Web API limit is 10 req/s per username; we enforce max 5 req/s (200ms spacing) for a 50% safety margin. */
export const IBKR_GLOBAL_MIN_SPACING_MS = 200;
export const IBKR_GLOBAL_MAX_REQ_PER_SEC = 5;

/** Skip /tickle keepalive when another /iserver/* call already refreshed the session within 45s. */
export const IBKR_KEEPALIVE_SKIP_IF_ACTIVE_MS = 45_000;

/** Without a successful `/tickle` maintain within this window, do not assume `readyForBot` from iserver activity alone. */
export const IBKR_MAINTAIN_STALE_PROBE_MS = 5 * 60 * 1000;

/** Order Efficiency Ratio (OER) & duplicate-submission protections. */
export const IBKR_DEFAULT_ORDER_SYMBOL_COOLDOWN_MS = 15 * 60 * 1000;
export const IBKR_DEFAULT_MAX_ORDERS_PER_HOUR = 12;
