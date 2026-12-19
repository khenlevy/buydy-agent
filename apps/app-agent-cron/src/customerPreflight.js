import { assertLoopbackEndpoints } from "@buydy/se-agent-profile";
import { pingMongo } from "@buydy/se-mongo";

/**
 * Checks a customer machine can start. Each failure is one sentence the person can act on.
 * @param {NodeJS.ProcessEnv} env
 */
export async function assertCustomerPreflight(env) {
  const major = Number(String(process.versions.node).split(".")[0]);
  if (!(major >= 24)) {
    throw new Error("Install Node.js 24 or newer, then run yarn start again.");
  }
  if (!String(env.STOCKS_AGENT_SERVICE_TOKEN || "").trim()) {
    throw new Error("Set STOCKS_AGENT_SERVICE_TOKEN in .env, then run yarn start again.");
  }
  try {
    assertLoopbackEndpoints({ ...env, AGENT_DEPLOY_MODE: "customer" });
  } catch (err) {
    const reason = err?.reason || "customer_api_refused";
    if (reason === "customer_droplet_host_refused") {
      throw new Error(
        "Remove DO_DROPLET_HOST from the environment. This checkout does not open an SSH tunnel."
      );
    }
    if (reason === "endpoint_not_loopback") {
      throw new Error(
        "Ollama, IBKR, and Mongo must stay on 127.0.0.1. Only STOCKS_API_URL may be a public https address."
      );
    }
    throw new Error(
      err?.message ||
        "Set STOCKS_API_URL to an https:// address, or http://127.0.0.1 for a local API."
    );
  }
  const mongoUrl = env.MONGO_URL || "mongodb://127.0.0.1:27017/buydy_agent";
  const up = await pingMongo(mongoUrl, 2000);
  if (!up) {
    throw new Error(
      `MongoDB did not answer at ${mongoUrl} within 2 seconds. Start MongoDB on this computer, then run yarn start again.`
    );
  }
}
