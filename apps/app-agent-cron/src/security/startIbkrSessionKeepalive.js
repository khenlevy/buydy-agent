// IBKR gateway session supervisor: ticks ensure-process -> maintain -> recover, then reports and reschedules.

import {
  ensureIbkrGatewayProcessRunning,
  maintainIbkrBrokerageSession,
  readPersistedIbkrSafetyState,
  resolveIbkrSafetyStatePath,
} from "@buydy/se-ibkr";
import { recoverIbkrGatewaySession } from "./recoverIbkrGatewaySession.js";
import { resolveIbkrGatewayPaths } from "./resolveIbkrGatewayPaths.js";
import {
  createSupervisorState,
  markHealthy,
  nextKeepaliveDelayMs,
  resetRecoverBackoff,
} from "./startIbkrSessionKeepalive/keepaliveBackoff.js";
import { createBrowserLoginPrompter } from "./startIbkrSessionKeepalive/browserLoginPrompt.js";
import { createRecoveredListeners } from "./startIbkrSessionKeepalive/recoveredListeners.js";
import { reportSessionStatus } from "./startIbkrSessionKeepalive/reportSessionStatus.js";
import { logSupervisorWarn } from "./startIbkrSessionKeepalive/supervisorLogs.js";

const DEFAULT_HEALTHY_INTERVAL_MS = 60_000;
const MIN_HEALTHY_INTERVAL_MS = 15_000;

/**
 * Continuous IBKR gateway session supervisor (replaces a naive once-per-minute tickle).
 * - Never stops the recovery loop on 401, competing, or rate limit (uses backoff instead).
 * - Starts the gateway process when it is down. Does not kill a running JVM: a restart cannot recreate SSO and can drop a live session.
 * - Rebuilds brokerage bridge via SSO validate/reauthenticate (no credential submission).
 *
 * @param {{ env?: NodeJS.ProcessEnv, logger?: { business?: Function }, intervalMs?: number }} [options]
 * @returns {{
 *   stop: () => void,
 *   notifyAuthenticated: () => void,
 *   isPaused: () => boolean,
 *   requestRecover: () => Promise<void>,
 * }}
 */
export function startIbkrSessionKeepalive(options = {}) {
  const env = options.env || process.env;
  const log = options.logger;
  const healthyIntervalMs = Math.max(
    MIN_HEALTHY_INTERVAL_MS,
    Number(options.intervalMs) || DEFAULT_HEALTHY_INTERVAL_MS
  );
  const { installDir, logDir } = resolveIbkrGatewayPaths(env);
  const persistedAtStart = readPersistedIbkrSafetyState(resolveIbkrSafetyStatePath());
  const state = createSupervisorState({
    lastAuthenticatedAt: Date.parse(persistedAtStart.lastAuthenticatedAt || "") || 0,
  });
  const maybePromptBrowserLogin = createBrowserLoginPrompter({ env, log });
  const readyListeners = createRecoveredListeners();

  let stopped = false;
  let timer = null;
  let inFlight = false;

  function scheduleNext(delayMs) {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      tick().catch(() => {});
    }, delayMs);
    if (typeof timer.unref === "function") timer.unref();
  }

  function maintainSession() {
    return maintainIbkrBrokerageSession({
      gatewayUrl: env.IBKR_GATEWAY_URL,
      skipIfRecentlyActive: false,
    });
  }

  async function tick() {
    if (stopped || inFlight) return;
    inFlight = true;
    // Kept outside the try: a throw after a read still schedules from the last status seen.
    let status = null;
    try {
      await ensureIbkrGatewayProcessRunning({
        gatewayUrl: env.IBKR_GATEWAY_URL,
        installDir,
        logDir,
      });

      status = await maintainSession();
      if (!status.readyForBot && status.reason !== "tickle_401") {
        const recovered = await recoverIbkrGatewaySession({ env, logger: log });
        if (recovered.ok) status = await maintainSession();
      }

      reportSessionStatus(status, {
        log,
        state,
        maybePromptBrowserLogin,
        notifyRecovered: readyListeners.notify,
      });
    } catch (error) {
      logSupervisorWarn(log, error, state);
      state.consecutiveFailures += 1;
    } finally {
      inFlight = false;
      if (!stopped) {
        scheduleNext(nextKeepaliveDelayMs(state, status, healthyIntervalMs));
      }
    }
  }

  function requestRecover() {
    if (stopped) return Promise.resolve();
    resetRecoverBackoff(state);
    return tick();
  }

  scheduleNext(0);

  return {
    stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    notifyAuthenticated() {
      if (stopped) return;
      markHealthy(state);
      state.lastLoggedReason = null;
      requestRecover();
    },
    isPaused() {
      return state.degraded;
    },
    requestRecover,
    onRecovered: readyListeners.add,
  };
}
