import { logIbkrSelfHealStep } from "../ibkrSelfHealLog.js";
import { classifyIbkrTickle } from "../ibkrSessionValidity.js";
import {
  IBKR_KEEPALIVE_SKIP_IF_ACTIVE_MS,
  IBKR_MAINTAIN_STALE_PROBE_MS,
} from "../safety/constants.js";
import {
  isPersistedTimeActive,
  persistIbkrPenaltyBox,
  persistedTimeMs,
  readPersistedIbkrSafetyState,
  resolveIbkrSafetyStatePath,
  writePersistedIbkrSafetyState,
} from "../safety/safetyStateFile.js";
import { attemptIbkrBridgeRebuild } from "./bridgeRebuild.js";
import { buildIbkrGatewayLoginUrl, normalizeGatewayUrl } from "./gatewayConfig.js";
import {
  EMPTY_JSON_POST,
  hasLiveSsoCookie,
  readTickle,
  resolveGatewayFetch,
} from "./gatewayJson.js";
import { markSessionHealthy } from "./sessionHealth.js";

const PHASE_TO_REASON = Object.freeze({
  expiring: "sso_expiring",
  ready: "ok",
});

function probeOf(read) {
  return { tickleStatus: read.tickleStatus, authMessage: read.authMessage };
}

function applyValidityToMaintainResult(base, read, safetyPath) {
  const validity = classifyIbkrTickle(read);
  const readyForBot = validity.ordersAllowed === true;
  if (readyForBot) {
    markSessionHealthy(safetyPath);
  }
  return {
    ...base,
    ...read,
    apiProbe: probeOf(read),
    readyForBot,
    sessionLost: validity.phase === "sso_dead",
    sessionValidity: validity,
    reason: PHASE_TO_REASON[validity.phase] ?? validity.phase,
  };
}

/** True when a timestamp is set and younger than `windowMs`. */
function isRecent(iso, now, windowMs) {
  const ms = persistedTimeMs(iso);
  return Number.isFinite(ms) && ms > 0 && now - ms < windowMs;
}

function penaltyBoxResult({ gatewayUrl, loginUrl, penaltyUntil }) {
  return {
    running: true,
    gatewayUrl,
    loginUrl,
    tickleStatus: 429,
    authenticated: false,
    connected: false,
    competing: false,
    rateLimited: true,
    penaltyUntil,
    apiProbe: { tickleStatus: 429, authMessage: "rate_limited_penalty_box" },
    readyForBot: false,
    recovered: false,
    sessionLost: false,
    reason: "rate_limited_penalty_box",
  };
}

function skippedKeepaliveResult({ gatewayUrl, loginUrl }) {
  return {
    running: true,
    gatewayUrl,
    loginUrl,
    tickleStatus: 200,
    authenticated: true,
    connected: true,
    competing: false,
    apiProbe: { tickleStatus: 200, authMessage: null },
    readyForBot: true,
    recovered: false,
    sessionLost: false,
    skippedKeepalive: true,
    reason: "ok",
  };
}

function sessionLostResult(base) {
  logIbkrSelfHealStep("maintain_down", {
    reason: "tickle_401",
    sessionLost: true,
  });
  return { ...base, sessionLost: true, reason: "tickle_401" };
}

/**
 * Tickle 401/403. A cold 401 (no live cookie) is a lost session; a soft 401 with a live
 * cookie gets one bridge rebuild unless `attemptBridgeOn401` is false.
 */
async function handleTickleUnauthorized({ base, read, safetyPath, options, rebuildArgs }) {
  if (!hasLiveSsoCookie(read.ssoExpires)) {
    const persisted = readPersistedIbkrSafetyState(safetyPath);
    if (persisted.ssodhCooldownUntil) {
      writePersistedIbkrSafetyState(safetyPath, { ssodhCooldownUntil: null });
    }
    return sessionLostResult(base);
  }
  if (options.attemptBridgeOn401 !== false) {
    logIbkrSelfHealStep("tickle_401_attempt_bridge", {
      tickleStatus: read.tickleStatus,
    });
    const rebuilt = await attemptIbkrBridgeRebuild({
      ...rebuildArgs,
      hasActiveSsoSession: true,
    });
    if (rebuilt.ready && rebuilt.after) {
      logIbkrSelfHealStep("maintain_ready", {
        reason: "bridge_rebuilt_after_401",
        recovered: true,
      });
      return {
        ...base,
        ...rebuilt.after,
        apiProbe: probeOf(rebuilt.after),
        readyForBot: true,
        recovered: true,
        sessionLost: false,
        reason: "bridge_rebuilt_after_401",
      };
    }
  }
  return sessionLostResult(base);
}

function logLiveSessionResult(read, result) {
  logIbkrSelfHealStep(result.readyForBot ? "maintain_ready" : "maintain_down", {
    reason: result.reason,
    recovered: false,
    ssoExpires: read.ssoExpires,
    phase: result.sessionValidity?.phase,
    ordersAllowed: result.sessionValidity?.ordersAllowed,
  });
  return result;
}

/** Brokerage bridge down on a 200 tickle: rebuild it on the existing SSO session. */
async function rebuildDownBridge({ base, read, rebuildArgs }) {
  const rebuilt = await attemptIbkrBridgeRebuild({
    ...rebuildArgs,
    hasActiveSsoSession: hasLiveSsoCookie(read.ssoExpires),
  });
  const after = rebuilt.after || read;
  const result = {
    ...base,
    ...after,
    apiProbe: probeOf(after),
    readyForBot: rebuilt.ready,
    recovered: rebuilt.ready,
    sessionLost: rebuilt.lost,
    reason: rebuilt.reason,
  };
  logIbkrSelfHealStep(rebuilt.ready ? "maintain_ready" : "maintain_down", {
    reason: rebuilt.reason,
    recovered: rebuilt.ready,
    sessionLost: rebuilt.lost,
  });
  return result;
}

async function runMaintainIbkrBrokerageSession(options = {}) {
  const gatewayUrl = normalizeGatewayUrl(options.gatewayUrl);
  const loginUrl = buildIbkrGatewayLoginUrl(gatewayUrl);
  const safetyPath = resolveIbkrSafetyStatePath(options.stateFilePath);
  const gatewayFetch = resolveGatewayFetch(options);
  const healDelaysMs = options.healDelaysMs || {};
  const persisted = readPersistedIbkrSafetyState(safetyPath);
  const now = Date.now();
  const skipIfRecentlyActive = options.skipIfRecentlyActive !== false;

  logIbkrSelfHealStep("maintain_start", { skipIfRecentlyActive, gatewayUrl });

  if (isPersistedTimeActive(persisted.penaltyUntil, now)) {
    logIbkrSelfHealStep("penalty_box", {
      penaltyUntil: persisted.penaltyUntil,
    });
    return penaltyBoxResult({
      gatewayUrl,
      loginUrl,
      penaltyUntil: persisted.penaltyUntil,
    });
  }

  const recentIserverActivity = isRecent(
    persisted.lastIserverActivityAt,
    now,
    IBKR_KEEPALIVE_SKIP_IF_ACTIVE_MS
  );
  const maintainProbeFresh = isRecent(
    persisted.lastMaintainReadyAt,
    now,
    IBKR_MAINTAIN_STALE_PROBE_MS
  );
  if (skipIfRecentlyActive && recentIserverActivity && maintainProbeFresh) {
    logIbkrSelfHealStep("skip_assumed_ok", {
      lastIserverActivityAt: persisted.lastIserverActivityAt,
      lastMaintainReadyAt: persisted.lastMaintainReadyAt,
    });
    return skippedKeepaliveResult({ gatewayUrl, loginUrl });
  }

  const read = readTickle(await gatewayFetch(gatewayUrl, "/tickle", EMPTY_JSON_POST));
  logIbkrSelfHealStep("tickle_probe", {
    tickleStatus: read.tickleStatus,
    authenticated: read.authenticated,
    connected: read.connected,
    ssoExpires: read.ssoExpires,
  });
  const base = {
    running: true,
    gatewayUrl,
    loginUrl,
    ...read,
    apiProbe: probeOf(read),
    readyForBot: false,
    recovered: false,
    sessionLost: false,
    rateLimited: false,
    reason: "tickle_unreachable",
  };
  const rebuildArgs = { gatewayUrl, safetyPath, gatewayFetch, healDelaysMs };

  if (read.tickleStatus == null) {
    return base;
  }
  if (read.tickleStatus === 429) {
    const { untilIso } = persistIbkrPenaltyBox(safetyPath, "/tickle", Date.now());
    return {
      ...base,
      rateLimited: true,
      penaltyUntil: untilIso,
      reason: "rate_limited_penalty_box",
    };
  }
  if (read.tickleStatus === 401 || read.tickleStatus === 403) {
    return handleTickleUnauthorized({
      base,
      read,
      safetyPath,
      options,
      rebuildArgs,
    });
  }
  if (read.tickleStatus !== 200) {
    return { ...base, reason: "tickle_rejected" };
  }
  if (read.competing) {
    return { ...base, reason: "competing" };
  }
  if (read.authenticated && read.connected) {
    return logLiveSessionResult(read, applyValidityToMaintainResult(base, read, safetyPath));
  }
  return rebuildDownBridge({ base, read, rebuildArgs });
}

let maintainInFlight = null;

/**
 * POST /tickle about once a minute while a browser session already exists.
 * - Respects 15-minute HTTP 429 penalty-box cooldowns with zero network hits.
 * - Skips redundant /tickle when an /iserver/* call already refreshed the session within 45s.
 * - On 401/403, attempts one SSO bridge rebuild (no credential submission) before declaring session lost.
 * - A connected but unauthenticated bridge is attempted AT MOST ONCE per 30 minutes with
 *   `compete: false` and IBKR's mandatory 2-second post-init pause before re-checking.
 * Concurrent callers share one in-flight run.
 *
 * @param {{ gatewayUrl?: string, stateFilePath?: string | false | null, skipIfRecentlyActive?: boolean }} [options]
 */
export async function maintainIbkrBrokerageSession(options = {}) {
  if (maintainInFlight) return maintainInFlight;
  maintainInFlight = runMaintainIbkrBrokerageSession(options).finally(() => {
    maintainInFlight = null;
  });
  return maintainInFlight;
}
