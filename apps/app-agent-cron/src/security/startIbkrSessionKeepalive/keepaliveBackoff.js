// Supervisor backoff state and the delay until the next IBKR session tick.

import { nextSsoTickleDelayMs } from "@buydy/se-ibkr";

export const DEFAULT_RECOVER_INTERVAL_MS = 30_000;
const MAX_RECOVER_INTERVAL_MS = 5 * 60 * 1000;
const RECOVER_INTERVAL_STEP_MS = 15_000;
const MIN_PENALTY_WAIT_MS = 5_000;
const PENALTY_SLACK_MS = 2_000;
const MAX_PENALTY_WAIT_MS = 16 * 60 * 1000;

/** Mutable supervisor state shared by the tick, the backoff, and the log lines. */
export function createSupervisorState({ lastAuthenticatedAt = 0 } = {}) {
  return {
    degraded: false,
    consecutiveFailures: 0,
    recoverIntervalMs: DEFAULT_RECOVER_INTERVAL_MS,
    lastLoggedReason: null,
    lastAuthenticatedAt,
  };
}

/** Restart the recovery backoff (failure count and interval); `degraded` is untouched. */
export function resetRecoverBackoff(state) {
  state.consecutiveFailures = 0;
  state.recoverIntervalMs = DEFAULT_RECOVER_INTERVAL_MS;
}

/** Healthy again: clear `degraded` and the recovery backoff. */
export function markHealthy(state) {
  state.degraded = false;
  resetRecoverBackoff(state);
}

/**
 * Delay before the next tick, updating `state`:
 * - rate limited: wait out the penalty box (+2s, 5s..16m),
 * - ready: SSO-aware healthy cadence,
 * - 401 / session lost: healthy cadence (a human must log in; no backoff growth),
 * - anything else (including a null status after a thrown tick): +15s backoff up to 5m.
 */
export function nextKeepaliveDelayMs(state, status, healthyIntervalMs) {
  if (status?.rateLimited && status.penaltyUntil) {
    const until = new Date(status.penaltyUntil).getTime();
    const wait = Math.max(MIN_PENALTY_WAIT_MS, until - Date.now() + PENALTY_SLACK_MS);
    return Math.min(wait, MAX_PENALTY_WAIT_MS);
  }
  if (status?.readyForBot) {
    markHealthy(state);
    return nextSsoTickleDelayMs(status.ssoExpires, healthyIntervalMs);
  }
  if (status?.reason === "tickle_401" || status?.sessionLost) {
    state.degraded = true;
    return healthyIntervalMs;
  }
  state.degraded = true;
  state.consecutiveFailures += 1;
  state.recoverIntervalMs = Math.min(
    MAX_RECOVER_INTERVAL_MS,
    state.recoverIntervalMs + RECOVER_INTERVAL_STEP_MS
  );
  return state.recoverIntervalMs;
}
