import { logIbkrSelfHealStep } from "../ibkrSelfHealLog.js";
import { sleepMs } from "../shared/sleepMs.js";
import {
  IBKR_SSODH_ACTIVE_SSO_RETRY_MS,
  IBKR_SSODH_INIT_COOLDOWN_MS,
} from "../safety/constants.js";
import {
  isPersistedTimeActive,
  persistSsodhCooldownUntil,
  readPersistedIbkrSafetyState,
} from "../safety/safetyStateFile.js";
import { markSessionHealthy } from "./sessionHealth.js";
import { EMPTY_JSON_POST, fetchIbkrGatewayJson, isTickleReady, readTickle } from "./gatewayJson.js";

const DEFAULT_HEAL_DELAYS_MS = Object.freeze({
  reauth: 6_000,
  ssodh: 3_000,
  confirm: 1_500,
});
const SSODH_INIT_INIT = Object.freeze({
  method: "POST",
  body: JSON.stringify({ publish: true, compete: false }),
});

async function pause(ms) {
  if (ms > 0) await sleepMs(ms);
}

function ignoreBestEffort() {
  // Best-effort bridge step; the next /tickle reports the real state.
}

async function tickleRead(fetchGw, gatewayUrl) {
  return readTickle(await fetchGw(gatewayUrl, "/tickle", EMPTY_JSON_POST));
}

/** Re-tickle after a short pause so a momentary "ready" is not trusted. */
async function confirmLiveTickle(fetchGw, gatewayUrl, first, confirmDelayMs = 1_500) {
  await pause(confirmDelayMs);
  const again = await tickleRead(fetchGw, gatewayUrl);
  const held = isTickleReady(again);
  logIbkrSelfHealStep(held ? "tickle_confirm_ready" : "tickle_confirm_failed", {
    tickleStatus: again.tickleStatus,
    authenticated: again.authenticated,
    connected: again.connected,
    ssoExpires: again.ssoExpires,
    previousAuthenticated: first.authenticated === true,
  });
  return held ? again : { ...again, authenticated: false, connected: false };
}

/**
 * SSO cookie can stay live while both brokerage flags are false. The old gate
 * required connected:true, so ssodh never ran and trading stayed blocked until
 * the cookie expired and a login tab opened. Init whenever the cookie is alive
 * and either brokerage leg is down.
 */
function needsSsodhInit(after, hasActiveSsoSession) {
  return (
    after.tickleStatus === 200 &&
    !after.competing &&
    (!after.authenticated || !after.connected) &&
    (hasActiveSsoSession || after.ssoExpires > 0)
  );
}

async function runSsodhInit({
  fetchGw,
  gatewayUrl,
  safetyPath,
  hasActiveSsoSession,
  after,
  delayMs,
}) {
  const retryDelayMs = hasActiveSsoSession
    ? IBKR_SSODH_ACTIVE_SSO_RETRY_MS
    : IBKR_SSODH_INIT_COOLDOWN_MS;
  persistSsodhCooldownUntil(safetyPath, Date.now() + retryDelayMs);
  logIbkrSelfHealStep("bridge_rebuild_ssodh", {
    authenticated: after.authenticated,
    connected: after.connected,
    ssoExpires: after.ssoExpires,
  });
  await fetchGw(gatewayUrl, "/iserver/auth/ssodh/init", SSODH_INIT_INIT).catch(ignoreBestEffort);
  await pause(delayMs);
  return tickleRead(fetchGw, gatewayUrl);
}

function rebuildReason({ lost, ready, after }) {
  if (lost) return "tickle_401";
  if (ready) return "bridge_rebuilt";
  return after.competing ? "competing" : "bridge_down";
}

/**
 * Rebuild the brokerage bridge on an existing browser SSO session: `/sso/validate`,
 * `/iserver/reauthenticate`, and (outside the ssodh cooldown) one `ssodh/init` with
 * `compete: false`. Never submits credentials.
 *
 * @returns {Promise<{ ready: boolean, lost: boolean, after: object, reason: string }>}
 */
export async function attemptIbkrBridgeRebuild({
  gatewayUrl,
  safetyPath,
  hasActiveSsoSession,
  gatewayFetch,
  healDelaysMs = {},
}) {
  const fetchGw = gatewayFetch || ((u, p, i) => fetchIbkrGatewayJson(u, p, i));
  const reauthDelayMs = healDelaysMs.reauth ?? DEFAULT_HEAL_DELAYS_MS.reauth;
  const ssodhDelayMs = healDelaysMs.ssodh ?? DEFAULT_HEAL_DELAYS_MS.ssodh;

  logIbkrSelfHealStep("bridge_rebuild_start", { hasActiveSsoSession });

  const persisted = readPersistedIbkrSafetyState(safetyPath);
  const ssodhCoolingDown = isPersistedTimeActive(persisted.ssodhCooldownUntil, Date.now());

  logIbkrSelfHealStep("bridge_rebuild_sso_validate");
  await fetchGw(gatewayUrl, "/sso/validate", { method: "GET" }).catch(ignoreBestEffort);
  logIbkrSelfHealStep("bridge_rebuild_reauthenticate");
  await fetchGw(gatewayUrl, "/iserver/reauthenticate", EMPTY_JSON_POST).catch(ignoreBestEffort);
  await pause(reauthDelayMs);

  let after = await tickleRead(fetchGw, gatewayUrl);
  if (!ssodhCoolingDown && needsSsodhInit(after, hasActiveSsoSession)) {
    after = await runSsodhInit({
      fetchGw,
      gatewayUrl,
      safetyPath,
      hasActiveSsoSession,
      after,
      delayMs: ssodhDelayMs,
    });
  }

  if (isTickleReady(after)) {
    after = await confirmLiveTickle(
      fetchGw,
      gatewayUrl,
      after,
      healDelaysMs.confirm ?? DEFAULT_HEAL_DELAYS_MS.confirm
    );
  }

  const lost = after.tickleStatus === 401 || after.tickleStatus === 403;
  const ready = isTickleReady(after);
  if (ready) {
    markSessionHealthy(safetyPath, { ssodhCooldownUntil: null });
  } else if (lost && hasActiveSsoSession) {
    persistSsodhCooldownUntil(safetyPath, Date.now() + IBKR_SSODH_ACTIVE_SSO_RETRY_MS);
  }

  const reason = rebuildReason({ lost, ready, after });
  logIbkrSelfHealStep("bridge_rebuild_done", {
    ready,
    lost,
    reason,
    tickleStatus: after.tickleStatus,
    authenticated: after.authenticated,
    connected: after.connected,
  });

  return { ready, lost, after, reason };
}
