import { assertLoopbackOrAllowedHost } from "@buydy/se-ollama";
import { assertIbkrGatewayHost } from "@buydy/se-ibkr";
import { evaluateLiveTradingGate } from "@buydy/se-agent";

/**
 * Verifies the zero-inbound security posture before any scheduled agent run:
 * 1. Rejects `OLLAMA_HOST=0.0.0.0` (which would expose local Ollama to LAN/Wi-Fi).
 * 2. Verifies Ollama endpoint is loopback (`127.0.0.1`) unless explicitly allowlisted for internal Docker network.
 * 3. Verifies IBKR Gateway endpoint is loopback (`127.0.0.1`) unless explicitly allowlisted.
 * 4. Confirms whether order placement is armed or preview-only. Orders are armed only when
 *    `AGENT_ALLOW_ORDER_PLACEMENT=true` AND the live-trading gate finds no disagreement in the
 *    env (`evaluateLiveTradingGate`). Real money is decided by env alone; no code path arms it.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function verifyZeroInboundPosture(env = process.env) {
  const ollamaHostBind = String(env.OLLAMA_HOST || "").trim();
  if (ollamaHostBind.startsWith("0.0.0.0") || ollamaHostBind.startsWith("*")) {
    const err = new Error(
      `OLLAMA_LAN_EXPOSURE_BLOCKED: Security violation: OLLAMA_HOST="${ollamaHostBind}" exposes Ollama on all network interfaces. Set OLLAMA_HOST=127.0.0.1:11434.`
    );
    err.code = "OLLAMA_LAN_EXPOSURE_BLOCKED";
    throw err;
  }

  const llmProvider = String(env.AGENT_LLM_PROVIDER || "ollama")
    .trim()
    .toLowerCase();
  const ollamaBaseUrl = env.OLLAMA_BASE_URL || env.AGENT_LLM_BASE_URL || "http://127.0.0.1:11434";

  if (llmProvider === "ollama" || llmProvider === "local") {
    assertLoopbackOrAllowedHost(ollamaBaseUrl, {
      allowRemoteHost: env.OLLAMA_ALLOW_REMOTE_HOST === "true",
      allowedHosts: (env.OLLAMA_ALLOWED_HOSTS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });
  }

  const brokerMode = String(env.AGENT_BROKER_MODE || "paper-local")
    .trim()
    .toLowerCase();
  const ibkrGatewayUrl = env.IBKR_GATEWAY_URL || "https://127.0.0.1:5055";

  if (brokerMode.startsWith("ibkr")) {
    assertIbkrGatewayHost(ibkrGatewayUrl, {
      allowRemoteHost: env.IBKR_ALLOW_REMOTE_HOST === "true",
      allowedHosts: (env.IBKR_ALLOWED_HOSTS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });
  }

  const liveGate = evaluateLiveTradingGate(env);
  return {
    inboundListeningPorts: 0,
    llmProvider,
    brokerMode,
    dataMode: String(env.AGENT_DATA_MODE || "api")
      .trim()
      .toLowerCase(),
    allowOrderPlacement:
      env.AGENT_ALLOW_ORDER_PLACEMENT === "true" && liveGate.reasons.length === 0,
    liveGate,
  };
}
