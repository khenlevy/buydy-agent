import { sleepMs } from "../shared/sleepMs.js";

const STATUS_PROBE = Object.freeze({ isStatusProbe: true });
const SSODH_INIT_BODY = JSON.stringify({ publish: true, compete: false });
const REAUTH_MIN_PAUSE_MS = 6_000;
const SSODH_RETRY_MIN_PAUSE_MS = 3_000;
const LOGGED_OUT_AUTH_STATUS = Object.freeze({
  authenticated: false,
  connected: false,
  competing: false,
});

function loggedOutIserver() {
  return { authStatus: { ...LOGGED_OUT_AUTH_STATUS } };
}

function isFullyAuthenticated(auth) {
  return Boolean(auth?.authenticated && auth?.connected && !auth?.competing);
}

/**
 * Session status, ssodh init and `/tickle` keepalive for the broker adapter.
 * None of these submit credentials; a dead SSO needs the manual `yarn ibkr:login`.
 *
 * @param {{
 *   circuit: object,
 *   requestIbkr: Function,
 *   ssodhPostInitPauseMs: number,
 *   logger: { business: Function },
 * }} deps
 */
export function createSessionOps({ circuit, requestIbkr, ssodhPostInitPauseMs, logger }) {
  const postTickle = () => requestIbkr("/tickle", { method: "POST" }, STATUS_PROBE);
  const postSsodhInit = () =>
    requestIbkr(
      "/iserver/auth/ssodh/init",
      { method: "POST", body: SSODH_INIT_BODY },
      STATUS_PROBE
    );

  async function pauseAfterInit(minMs) {
    if (ssodhPostInitPauseMs > 0) {
      await sleepMs(minMs == null ? ssodhPostInitPauseMs : Math.max(minMs, ssodhPostInitPauseMs));
    }
  }

  async function getSessionStatus() {
    const snap = circuit.getSnapshot();
    if (snap.rateLimited) {
      return {
        reachable: false,
        authenticated: false,
        connected: false,
        rateLimited: true,
        penaltyUntil: snap.penaltyUntil,
        error: `Rate-limit cooldown active until ${snap.penaltyUntil}`,
      };
    }
    try {
      const status = await requestIbkr("/iserver/auth/status", { method: "POST" }, STATUS_PROBE);
      return {
        reachable: true,
        authenticated: Boolean(status?.authenticated),
        connected: Boolean(status?.connected),
        competing: Boolean(status?.competing),
        raw: status,
      };
    } catch (error) {
      return {
        reachable: false,
        authenticated: false,
        connected: false,
        error: error?.message || String(error),
      };
    }
  }

  async function ensureBrokerageSession() {
    if (!circuit.canAttemptSsodhInit()) return { attempted: false };
    try {
      const initRes = await postSsodhInit();
      await pauseAfterInit(null);
      const ok = Boolean(initRes?.authenticated);
      circuit.recordSsodhInitOutcome(ok);
      return { attempted: true, authenticated: ok };
    } catch {
      // A failed init is reported as not authenticated and starts the ssodh cooldown.
      circuit.recordSsodhInitOutcome(false);
      return { attempted: true, authenticated: false };
    }
  }

  /** `/tickle`, or the halt shape for 401/403/429 (other errors rethrow). */
  async function firstTickle() {
    try {
      return { tickle: await postTickle() };
    } catch (err) {
      const status = err?.statusCode;
      if (status !== 401 && status !== 403 && status !== 429) throw err;
      logger.business("[ibkr] tickle-halt", {
        statusCode: status,
        reason: status === 429 ? "rate_limited_penalty_box" : "no_sso_session",
      });
      return {
        halted: {
          sessionLost: status === 401 || status === 403,
          rateLimited: status === 429,
          tickleStatus: status,
          iserver: loggedOutIserver(),
        },
      };
    }
  }

  /**
   * SSO cookie alive but brokerage bridge down: `/sso/validate` + `/iserver/reauthenticate`,
   * then one guarded ssodh init if the bridge is connected but unauthenticated.
   */
  async function rebuildBridge(hasActiveSso) {
    // Reserve cooldown immediately before HTTP dispatch so concurrent callers never double-init.
    circuit.recordSsodhInitOutcome(false, { activeSso: hasActiveSso });
    await requestIbkr("/sso/validate", { method: "GET" }, STATUS_PROBE).catch(() => {
      // Best-effort warm-up; the following /tickle reports the real state.
    });
    await requestIbkr(
      "/iserver/reauthenticate",
      { method: "POST", body: "{}" },
      STATUS_PROBE
    ).catch(() => {
      // Best-effort; the following /tickle reports the real state.
    });
    await pauseAfterInit(REAUTH_MIN_PAUSE_MS);
    let second = await postTickle();
    let secondAuth = second?.iserver?.authStatus;
    if (secondAuth?.connected && !secondAuth?.authenticated && !secondAuth?.competing) {
      await postSsodhInit().catch(() => {
        // Best-effort; the following /tickle reports the real state.
      });
      await pauseAfterInit(SSODH_RETRY_MIN_PAUSE_MS);
      second = await postTickle();
      secondAuth = second?.iserver?.authStatus;
    }
    if (isFullyAuthenticated(secondAuth)) {
      circuit.recordSsodhInitOutcome(true);
    }
    return second;
  }

  async function tickleSession() {
    const snap = circuit.getSnapshot();
    if (snap.rateLimited) {
      return {
        sessionLost: false,
        rateLimited: true,
        penaltyUntil: snap.penaltyUntil,
        tickleStatus: 429,
        iserver: loggedOutIserver(),
      };
    }

    const { tickle, halted } = await firstTickle();
    if (halted) return halted;

    const auth = tickle?.iserver?.authStatus;
    if (auth?.competing) {
      logger.business("[ibkr] tickle-competing", { reason: "other_session" });
      return tickle;
    }
    if (auth?.authenticated && auth?.connected) {
      circuit.clearSessionHaltOnAuthenticated();
      return tickle;
    }
    const hasActiveSso = Number(tickle?.ssoExpires) > 0;
    const canRebuildBridge =
      hasActiveSso && (!auth?.connected || !auth?.authenticated) && circuit.canAttemptSsodhInit();
    if (!canRebuildBridge) {
      return tickle;
    }
    return rebuildBridge(hasActiveSso);
  }

  return { getSessionStatus, ensureBrokerageSession, tickleSession };
}
