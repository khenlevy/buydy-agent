import {
  agentEnvFilePath,
  parseSimpleDotEnvFile,
  resolveAgentProfile,
} from "@buydy/se-agent-profile";

/**
 * Whether the owner's trader has a Buydy token. This page runs without the trader's env, so it
 * looks in the env file the trader loads. Only yes or no leaves here, never the token.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function ownerBuydyConnected(env = process.env) {
  const saved = parseSimpleDotEnvFile(agentEnvFilePath(resolveAgentProfile(env).envFile, env));
  return Boolean(
    String(saved.STOCKS_AGENT_ACCESS_TOKEN || saved.STOCKS_AGENT_SERVICE_TOKEN || "").trim()
  );
}
