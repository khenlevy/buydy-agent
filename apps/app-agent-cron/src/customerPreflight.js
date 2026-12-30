import { readCustomerHealth } from "@buydy/se-agent";
import { assertLoopbackEndpoints } from "@buydy/se-agent-profile";

function fixCommands(platform) {
  if (platform === "win32") {
    return {
      ollama:
        "Install Ollama from https://ollama.com/download/windows and run: ollama pull qwen3.5:9b",
    };
  }
  return {
    ollama: "brew install ollama && ollama pull qwen3.5:9b",
  };
}

/**
 * Checks a customer machine can start. Each failure is one sentence the person can act on.
 * @param {NodeJS.ProcessEnv} env
 * @param {{ platform?: string, timeoutMs?: number, readHealth?: typeof readCustomerHealth }} [options]
 */
export async function assertCustomerPreflight(env, options = {}) {
  const platform = options.platform || process.platform;
  const timeoutMs = options.timeoutMs || 2000;
  const fixes = fixCommands(platform);
  const major = Number(options.nodeMajor ?? String(process.versions.node).split(".")[0]);
  if (!(major >= 24)) {
    throw new Error("Install Node.js 24 or newer, then run yarn start again.");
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
        "Ollama and IBKR must stay on 127.0.0.1. Only STOCKS_API_URL may be a public https address."
      );
    }
    throw new Error(
      err?.message ||
        "Set STOCKS_API_URL to an https:// address, or http://127.0.0.1 for a local API."
    );
  }
  const health = await (options.readHealth || readCustomerHealth)(env, timeoutMs);
  if (!health.ollama) {
    throw new Error(
      `Ollama did not answer at http://127.0.0.1:11434 within 2 seconds. ${fixes.ollama}`
    );
  }
  if (!health.ollamaModel) {
    throw new Error(
      "Ollama is running but qwen3.5:9b is not installed. Run: ollama pull qwen3.5:9b"
    );
  }
}
