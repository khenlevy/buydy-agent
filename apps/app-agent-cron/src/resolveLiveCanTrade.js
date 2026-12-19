import { maintainIbkrBrokerageSession } from "@buydy/se-ibkr";
import { sessionAlive } from "./traderGuards.js";

/**
 * Re-probe a logged-out IBKR session at most every 50 seconds.
 * Mutates `session.ready` and `session.ibkr` the same way the cycle did inline.
 *
 * @param {{
 *   env: NodeJS.ProcessEnv,
 *   broker: object,
 *   brokerIsIbkr: boolean,
 *   allowOrderPlacement: boolean,
 *   session: { ready: boolean, ibkr: boolean, reason?: string },
 *   onAuthenticated?: () => void,
 *   maintain?: typeof maintainIbkrBrokerageSession,
 * }} deps
 */
export function createResolveLiveCanTrade(deps) {
  let lastLiveSessionProbeAt = Date.now();
  const maintain = deps.maintain || maintainIbkrBrokerageSession;
  const probeCooldownMs = Number.isFinite(deps.probeCooldownMs) ? deps.probeCooldownMs : 50_000;
  return async function resolveLiveCanTrade() {
    if (!deps.allowOrderPlacement) return false;
    if (!deps.brokerIsIbkr) return deps.session.ready;
    const broker = deps.broker;
    const safety = typeof broker?.getSafetyStatus === "function" ? broker.getSafetyStatus() : null;
    if (
      safety &&
      (safety.rateLimited || safety.sessionLost || safety.competing || safety.accountRestriction)
    ) {
      note(
        deps.session,
        false,
        safety.rateLimited
          ? "rate_limited"
          : safety.sessionLost
            ? "session_lost"
            : safety.competing
              ? "competing"
              : "account_restriction"
      );
      return false;
    }
    if (deps.session.ready) return true;
    const nowMs = Date.now();
    if (nowMs - lastLiveSessionProbeAt < probeCooldownMs) return false;
    lastLiveSessionProbeAt = nowMs;
    const maintained = await maintain({
      gatewayUrl: deps.env.IBKR_GATEWAY_URL,
    }).catch(() => null);
    if (sessionAlive(maintained)) {
      note(deps.session, true, maintained?.reason || "ok");
      deps.onAuthenticated?.();
      return true;
    }
    note(deps.session, false, maintained?.reason || "down");
    return false;
  };
}

/**
 * @param {{ ready: boolean, ibkr: boolean, reason?: string }} session
 * @param {boolean} ready
 * @param {string} reason
 */
function note(session, ready, reason) {
  session.ready = ready;
  session.ibkr = ready;
  if ("reason" in session) session.reason = reason;
}
