/** Default model when `OPENAI_MODEL` is unset. */
export const OPENAI_DEFAULT_MODEL = "gpt-4o";

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function resolveOpenAiConfig(env = process.env) {
  return {
    apiKey: (typeof env.OPENAI_API_KEY === "string" && env.OPENAI_API_KEY.trim()) || "",
    model:
      (typeof env.OPENAI_MODEL === "string" && env.OPENAI_MODEL.trim()) || OPENAI_DEFAULT_MODEL,
  };
}

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function isOpenAiConfigured(env = process.env) {
  return Boolean(resolveOpenAiConfig(env).apiKey);
}
