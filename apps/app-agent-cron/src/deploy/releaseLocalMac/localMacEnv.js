// Pure env readings shared by the Mac release steps: NODE_ENV for launchd and the requested model.

import { localMacDeployConfig } from "../../../deployConfig.js";

/** `development` for `development`/`dev`, otherwise `production`. */
export function normalizeLaunchNodeEnv(value) {
  return value === "development" || value === "dev" ? "development" : "production";
}

/** `OLLAMA_MODEL`, else `AGENT_LLM_MODEL`, else the deploy default model. */
export function requestedOllamaModel(env) {
  return env.OLLAMA_MODEL || env.AGENT_LLM_MODEL || localMacDeployConfig.defaultModel;
}
