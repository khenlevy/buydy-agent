/**
 * Public entry point for IBKR safety guards. Each concern lives in `./safety/`:
 *
 * - `constants.js`               cooldowns, pacing and OER limits
 * - `safetyStateFile.js`         shared `ibkr-safety-state.json` (penalty box, ssodh cooldown)
 * - `endpointPacing.js`          per-endpoint pacing table
 * - `pacer.js`                   FIFO mutex + rate pacer
 * - `safetyCircuit.js`           401/403/429/competing/account circuit breaker
 * - `accountValidation.js`       `/portfolio/accounts` checks
 * - `orderReplyClassifier.js`    `/iserver/reply/{id}` warning verdicts
 * - `whatIfErrors.js`            `/orders/whatif` rejection errors
 * - `orderSubmissionGuard.js`    whole shares, duplicate cooldown, hourly cap
 * - `tickRounding.js`            tick ladders
 * - `alignOrderToContractRules.js` lots, currency, single-leg venues
 * - `marketSnapshot.js`          live quote reconciliation
 */
export {
  IBKR_PENALTY_BOX_COOLDOWN_MS,
  IBKR_SSODH_INIT_COOLDOWN_MS,
  IBKR_SSODH_ACTIVE_SSO_RETRY_MS,
  IBKR_SSODH_POST_INIT_PAUSE_MS,
  IBKR_GLOBAL_MIN_SPACING_MS,
  IBKR_GLOBAL_MAX_REQ_PER_SEC,
  IBKR_KEEPALIVE_SKIP_IF_ACTIVE_MS,
  IBKR_MAINTAIN_STALE_PROBE_MS,
  IBKR_DEFAULT_ORDER_SYMBOL_COOLDOWN_MS,
  IBKR_DEFAULT_MAX_ORDERS_PER_HOUR,
} from "./safety/constants.js";
export {
  resolveIbkrSafetyStatePath,
  readPersistedIbkrSafetyState,
  writePersistedIbkrSafetyState,
} from "./safety/safetyStateFile.js";
export { resolveIbkrEndpointPacingRule } from "./safety/endpointPacing.js";
export { createIbkrPacer } from "./safety/pacer.js";
export { createIbkrSafetyCircuit } from "./safety/safetyCircuit.js";
export { validateIbkrPortfolioAccounts } from "./safety/accountValidation.js";
export {
  IBKR_BLOCKED_WARNING_IDS,
  IBKR_SAFE_BRACKET_WARNING_IDS,
  classifyIbkrOrderReply,
} from "./safety/orderReplyClassifier.js";
export { asWhatIfPermissionError } from "./safety/whatIfErrors.js";
export {
  IBKR_VENUE_REFUSAL_REASONS,
  classifyIbkrVenueRefusal,
  asVenueRefusalError,
  redactIbkrMessage,
} from "./safety/venueRefusal.js";
export {
  sanitizeIbkrClientOrderId,
  createIbkrOrderSubmissionGuard,
} from "./safety/orderSubmissionGuard.js";
export { resolveTickForPrice, roundToIbkrTick } from "./safety/tickRounding.js";
export { alignOrderToContractRules } from "./safety/alignOrderToContractRules.js";
export {
  parseIbkrSnapshotField,
  reconcileOrderWithMarketSnapshot,
} from "./safety/marketSnapshot.js";
