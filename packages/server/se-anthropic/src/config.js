/** Default model when `ANTHROPIC_LLM_MODEL` is unset. */
export const ANTHROPIC_DEFAULT_MODEL = "claude-haiku-4-5";

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function resolveAnthropicConfig(env = process.env) {
  return {
    apiKey: (typeof env.ANTHROPIC_API_KEY === "string" && env.ANTHROPIC_API_KEY.trim()) || "",
    model:
      (typeof env.ANTHROPIC_LLM_MODEL === "string" && env.ANTHROPIC_LLM_MODEL.trim()) ||
      ANTHROPIC_DEFAULT_MODEL,
  };
}

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function isAnthropicConfigured(env = process.env) {
  return Boolean(resolveAnthropicConfig(env).apiKey);
}
