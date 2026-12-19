import { logIbkrSelfHealStep, maintainIbkrBrokerageSession } from "@buydy/se-ibkr";

let recoverInFlight = null;

/**
 * Rebuild the IBKR brokerage API bridge on an existing browser SSO session.
 * Never submits username/password — only `/sso/validate`, `/iserver/reauthenticate`,
 * and guarded `ssodh/init` (compete: false) via {@link maintainIbkrBrokerageSession}.
 *
 * @param {{ env?: NodeJS.ProcessEnv, logger?: { business?: Function } }} [options]
 * @returns {Promise<{ ok: boolean, recovered?: boolean, reason?: string, sessionLost?: boolean, loginUrl?: string }>}
 */
export async function recoverIbkrGatewaySession(options = {}) {
  if (recoverInFlight) return recoverInFlight;

  const env = options.env || process.env;
  const log = options.logger;

  recoverInFlight = (async () => {
    logIbkrSelfHealStep("recover_start");
    try {
      const status = await maintainIbkrBrokerageSession({
        gatewayUrl: env.IBKR_GATEWAY_URL,
        skipIfRecentlyActive: false,
      });

      log?.business?.("[app-agent-cron] ibkr-auto-recover", {
        readyForBot: status.readyForBot === true,
        recovered: status.recovered === true,
        sessionLost: status.sessionLost === true,
        rateLimited: status.rateLimited === true,
        competing: status.competing === true,
        reason: status.reason || null,
        tickleStatus: status.apiProbe?.tickleStatus ?? status.tickleStatus ?? null,
        autoLogin: false,
      });

      const out = {
        ok: status.readyForBot === true,
        recovered: status.recovered === true,
        reason: status.reason,
        sessionLost: status.sessionLost === true,
        loginUrl: status.loginUrl,
      };
      logIbkrSelfHealStep("recover_done", out);
      return out;
    } catch (error) {
      log?.business?.("[app-agent-cron] ibkr-auto-recover-warn", {
        error: error?.message || String(error),
        autoLogin: false,
      });
      return {
        ok: false,
        reason: "recover_failed",
      };
    } finally {
      recoverInFlight = null;
    }
  })();

  return recoverInFlight;
}
