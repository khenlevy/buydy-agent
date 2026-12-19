import { ibkrError } from "../shared/ibkrError.js";
import {
  IBKR_PENALTY_BOX_COOLDOWN_MS,
  IBKR_SSODH_ACTIVE_SSO_RETRY_MS,
  IBKR_SSODH_INIT_COOLDOWN_MS,
} from "./constants.js";
import {
  persistIbkrPenaltyBox,
  persistSsodhCooldownUntil,
  persistedTimeMs,
  readPersistedIbkrSafetyState,
  resolveIbkrSafetyStatePath,
  writePersistedIbkrSafetyState,
} from "./safetyStateFile.js";

/** A `sessionHealthyAt` written by another process within this window clears `sessionLost`. */
const SESSION_HEALTHY_FRESH_MS = 120_000;

function isFutureMs(ms, now) {
  return Number.isFinite(ms) && ms > now;
}

/** Raise `current` to the persisted value when the persisted one is later. */
function laterOf(current, iso) {
  const disk = persistedTimeMs(iso);
  return Number.isFinite(disk) && disk > current ? disk : current;
}

/**
 * Circuit breaker preventing repeated calls on 401/403 (logged out), 429 (IP penalty box),
 * competing sessions, restricted accounts, or repeated ssodh/init retries.
 *
 * @param {{ stateFilePath?: string | false | null, nowFn?: () => number, logger?: object }} [options]
 */
export function createIbkrSafetyCircuit(options = {}) {
  const stateFilePath = resolveIbkrSafetyStatePath(options.stateFilePath);
  const nowFn = options.nowFn || (() => Date.now());
  const log = options.logger || null;

  const initialDisk = readPersistedIbkrSafetyState(stateFilePath);
  let penaltyUntilMs = persistedTimeMs(initialDisk.penaltyUntil);
  let ssodhCooldownUntilMs = persistedTimeMs(initialDisk.ssodhCooldownUntil);
  let lastIserverActivityAtMs = persistedTimeMs(initialDisk.lastIserverActivityAt);
  let sessionLost = false;
  let competing = false;
  let accountRestriction = null;

  /** Other processes (gateway maintain, other adapters) share the same state file. */
  function syncFromDisk() {
    if (!stateFilePath) return;
    const disk = readPersistedIbkrSafetyState(stateFilePath);
    penaltyUntilMs = laterOf(penaltyUntilMs, disk.penaltyUntil);
    ssodhCooldownUntilMs = laterOf(ssodhCooldownUntilMs, disk.ssodhCooldownUntil);
    lastIserverActivityAtMs = laterOf(lastIserverActivityAtMs, disk.lastIserverActivityAt);
    const healthyAt = persistedTimeMs(disk.sessionHealthyAt);
    const now = nowFn();
    if (Number.isFinite(healthyAt) && healthyAt > 0 && now - healthyAt < SESSION_HEALTHY_FRESH_MS) {
      sessionLost = false;
    }
  }

  function getSnapshot() {
    syncFromDisk();
    const now = nowFn();
    const rateLimited = isFutureMs(penaltyUntilMs, now);
    const ssodhCoolingDown = isFutureMs(ssodhCooldownUntilMs, now);
    return {
      rateLimited,
      penaltyUntil: rateLimited ? new Date(penaltyUntilMs).toISOString() : null,
      penaltyRemainingMs: rateLimited ? penaltyUntilMs - now : 0,
      ssodhCoolingDown,
      ssodhCooldownUntil: ssodhCoolingDown ? new Date(ssodhCooldownUntilMs).toISOString() : null,
      sessionLost,
      competing,
      accountRestriction,
      lastIserverActivityAtMs: lastIserverActivityAtMs || 0,
    };
  }

  function assertRequestAllowed(apiPath, { isStatusProbe = false, isOrderAction = false } = {}) {
    const snap = getSnapshot();
    if (snap.rateLimited) {
      throw ibkrError(
        `IBKR rate-limit circuit breaker open until ${snap.penaltyUntil} (HTTP 429 cooldown — zero retries to prevent IP block).`,
        "IBKR_RATE_LIMIT_PENALTY_BOX",
        429,
        { penaltyUntil: snap.penaltyUntil }
      );
    }
    if (isOrderAction && snap.accountRestriction) {
      throw ibkrError(
        `IBKR order blocked by account safety restriction (${snap.accountRestriction.code}): ${snap.accountRestriction.message}`,
        snap.accountRestriction.code,
        403
      );
    }
    if (!isStatusProbe && snap.sessionLost) {
      throw ibkrError(
        "IBKR session is logged out (401/403). Automated retries are disabled to protect the account; sign in manually via `yarn ibkr:login`.",
        "IBKR_SESSION_LOGGED_OUT",
        401
      );
    }
    if (!isStatusProbe && snap.competing) {
      throw ibkrError(
        "IBKR competing brokerage session detected on another platform (TWS/Mobile/Portal). Refusing to steal or force-retry session.",
        "IBKR_COMPETING_SESSION",
        409
      );
    }
  }

  function recordRateLimited(apiPath, now) {
    const tripped = persistIbkrPenaltyBox(stateFilePath, apiPath, now);
    penaltyUntilMs = tripped.penaltyUntilMs;
    log?.business?.("[ibkr:safety] rate-limit-penalty-box-tripped", {
      apiPath,
      penaltyUntil: tripped.untilIso,
      cooldownMinutes: IBKR_PENALTY_BOX_COOLDOWN_MS / 60_000,
    });
  }

  function recordSuccess(apiPath, auth, now) {
    if (auth?.authenticated === true && auth?.connected === true && !auth?.competing) {
      sessionLost = false;
      competing = false;
    } else if (auth?.competing === false) {
      competing = false;
    }
    const isAuthenticatedIserverTraffic =
      String(apiPath || "").startsWith("/iserver/") &&
      auth?.authenticated !== false &&
      auth?.connected !== false;
    if (isAuthenticatedIserverTraffic) {
      lastIserverActivityAtMs = now;
      writePersistedIbkrSafetyState(stateFilePath, {
        lastIserverActivityAt: new Date(now).toISOString(),
      });
    }
  }

  function recordHttpResult(apiPath, status, body = null) {
    const now = nowFn();
    if (status === 429) {
      recordRateLimited(apiPath, now);
      return;
    }
    if (status === 401 || status === 403) {
      sessionLost = true;
      return;
    }
    const auth = body?.iserver?.authStatus || body || {};
    if (auth?.competing === true) {
      competing = true;
      return;
    }
    if (status >= 200 && status < 300) {
      recordSuccess(apiPath, auth, now);
    }
  }

  function canAttemptSsodhInit() {
    const snap = getSnapshot();
    return !(snap.rateLimited || snap.sessionLost || snap.competing || snap.ssodhCoolingDown);
  }

  function recordSsodhInitOutcome(authenticated, { activeSso = false } = {}) {
    const now = nowFn();
    if (authenticated) {
      ssodhCooldownUntilMs = 0;
      sessionLost = false;
      competing = false;
      writePersistedIbkrSafetyState(stateFilePath, {
        ssodhCooldownUntil: null,
      });
      return;
    }
    const delayMs = activeSso ? IBKR_SSODH_ACTIVE_SSO_RETRY_MS : IBKR_SSODH_INIT_COOLDOWN_MS;
    ssodhCooldownUntilMs = now + delayMs;
    persistSsodhCooldownUntil(stateFilePath, ssodhCooldownUntilMs);
  }

  function recordAccountRestriction(code, message) {
    accountRestriction = { code, message };
    log?.business?.("[ibkr:safety] account-restriction-latched", {
      code,
      message,
    });
  }

  function clearSessionHaltOnAuthenticated() {
    sessionLost = false;
    competing = false;
  }

  return {
    getSnapshot,
    assertRequestAllowed,
    recordHttpResult,
    canAttemptSsodhInit,
    recordSsodhInitOutcome,
    recordAccountRestriction,
    clearSessionHaltOnAuthenticated,
  };
}
