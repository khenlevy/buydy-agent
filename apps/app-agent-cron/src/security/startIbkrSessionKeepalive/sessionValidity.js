// Classifies a session read, persists its validity (and last full auth), and flags an SSO rollover grace.

import {
  classifyIbkrTickle,
  resolveIbkrSafetyStatePath,
  writePersistedIbkrSafetyState,
} from "@buydy/se-ibkr";

/** An SSO-dead read within this long after the last full auth is treated as a session rollover. */
const SSO_ROLLOVER_GRACE_MS = 60_000;

function isFullyAuthenticated(validity) {
  return validity.authenticated && validity.connected && validity.tickleStatus === 200;
}

/**
 * Classify `status`, stamp `state.lastAuthenticatedAt` on a full auth, and persist
 * `sessionValidity` (+ `lastAuthenticatedAt`) to the IBKR safety state file.
 *
 * @returns {{ validity: Object, rolloverGrace: boolean }}
 */
export function recordSessionValidity(status, state) {
  const validity = classifyIbkrTickle(status);
  const safetyPatch = { sessionValidity: validity };
  if (isFullyAuthenticated(validity)) {
    state.lastAuthenticatedAt = Date.now();
    safetyPatch.lastAuthenticatedAt = new Date(state.lastAuthenticatedAt).toISOString();
  }
  const deadSinceMs =
    validity.phase === "sso_dead" && state.lastAuthenticatedAt > 0
      ? Date.now() - state.lastAuthenticatedAt
      : 0;
  const rolloverGrace =
    validity.phase === "sso_dead" && deadSinceMs > 0 && deadSinceMs < SSO_ROLLOVER_GRACE_MS;
  writePersistedIbkrSafetyState(resolveIbkrSafetyStatePath(), safetyPatch);
  return { validity, rolloverGrace };
}
