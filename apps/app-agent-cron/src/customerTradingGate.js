// Single job: say whether a client's trader may run a cycle, from what Buydy says about its token.
// Every market read needs a token Buydy accepts. A missing or refused token waits for Buydy Login;
// an expired one (the free months ended and nothing is paid) keeps the agent frozen: no cycle, so
// no new orders, until the user pays and Buydy accepts the same token again.
import { WAITING_FOR_BUYDY_STATUS, buydyLoginNeeded, checkBuydyToken } from "@buydy/se-agent";
import { reloadCustomerAgentToken } from "./customerEnv.js";

/**
 * @param {{ env?: NodeJS.ProcessEnv, checkToken?: typeof checkBuydyToken, reloadToken?: typeof reloadCustomerAgentToken }} [deps]
 * @returns {() => Promise<string|null>} a status to wait with, or null to run
 */
export function createCustomerBlockedStatus({
  env = process.env,
  checkToken = checkBuydyToken,
  reloadToken = reloadCustomerAgentToken,
} = {}) {
  return async function blockedStatus() {
    // Read per cycle: Buydy Login can save a new token after the trader started.
    reloadToken(env);
    return buydyLoginNeeded(await checkToken(env)) ? WAITING_FOR_BUYDY_STATUS : null;
  };
}
