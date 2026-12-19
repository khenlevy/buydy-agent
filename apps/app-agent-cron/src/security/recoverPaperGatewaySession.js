import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { agentHome } from "@buydy/se-agent-profile";
import { recoverIbkrGatewaySession } from "./recoverIbkrGatewaySession.js";

const HOLD_NAME = "ibkr-login-hold.json";

let loggedHold = false;

export function ibkrLoginHoldPath() {
  // The login hold belongs to the shared IBKR gateway, so it lives in the shared log root.
  return path.join(agentHome(), "logs", "agent-trader", HOLD_NAME);
}

export function readIbkrLoginHold() {
  const file = ibkrLoginHoldPath();
  if (!file || !existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : { reason: "held" };
  } catch {
    return { reason: "held" };
  }
}

/**
 * A rejected sign-in stays held across restarts. Deleting this file is a deliberate
 * choice to allow one later attempt. The file stores no username or password.
 *
 * @param {string} reason
 */
export function writeIbkrLoginHold(reason) {
  const file = ibkrLoginHoldPath();
  if (!file) return null;
  mkdirSync(path.dirname(file), { recursive: true });
  const doc = {
    reason: reason || "credentials_rejected",
    at: new Date().toISOString(),
    autoLogin: false,
  };
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600 });
  return doc;
}

/**
 * @deprecated Use {@link recoverIbkrGatewaySession}. Kept for scripts importing this path.
 * A hard SSO loss still needs a one-time browser login (`yarn ibkr:login`); no password automation.
 *
 * @param {{ env?: NodeJS.ProcessEnv, logger?: { business?: Function } }} [options]
 */
export function recoverPaperGatewaySession(options = {}) {
  return recoverIbkrGatewaySession(options).then((result) => {
    if (!result.ok && result.sessionLost && !readIbkrLoginHold()) {
      if (!loggedHold) {
        loggedHold = true;
        writeIbkrLoginHold("manual_login_required");
        options.logger?.business?.("[app-agent-cron] ibkr-paper-relogin", {
          phase: "sso_expired",
          reason: "manual_login_required",
          autoLogin: false,
        });
      }
    }
    return result;
  });
}
