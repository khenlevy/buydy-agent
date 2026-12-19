// After one session read: persist validity, prompt the manual login on SSO death, log, notify when ready.

import { browserLoginPromptedRecently } from "./browserLoginPrompt.js";
import { recordSessionValidity } from "./sessionValidity.js";
import { logSupervisorReasonChange, logSupervisorTick } from "./supervisorLogs.js";

/**
 * @param {Object} status - `maintainIbkrBrokerageSession` result
 * @param {{ log?: Object, state: Object, maybePromptBrowserLogin: Function,
 *   notifyRecovered: Function }} ctx
 */
export function reportSessionStatus(
  status,
  { log, state, maybePromptBrowserLogin, notifyRecovered }
) {
  const { validity, rolloverGrace } = recordSessionValidity(status, state);
  // A short tickle 200 between two 401s is not a finished login. One tab
  // covers the whole cooldown, including after that flicker.
  const alreadyPromptedRecently = browserLoginPromptedRecently();
  if (validity.phase === "sso_dead" && !rolloverGrace && !alreadyPromptedRecently) {
    maybePromptBrowserLogin({
      ...status,
      sessionLost: true,
      reason: status.reason,
      allowCreate: true,
    });
  }

  const reason = validity.phase || status.reason || "down";
  logSupervisorTick(log, { status, validity, reason, state });
  logSupervisorReasonChange(log, { status, reason, state });

  if (status.readyForBot) {
    notifyRecovered(status);
  }
}
