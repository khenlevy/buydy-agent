import { completeAnthropicText } from "./completeText.js";
import { resolveAnthropicConfig } from "./config.js";

/**
 * Generate markdown article body via Anthropic Messages API.
 *
 * @param {Object} opts
 * @param {string} opts.systemPrompt
 * @param {string} opts.userPrompt
 * @param {NodeJS.ProcessEnv} [opts.env=process.env]
 * @param {number} [opts.maxTokens=4096]
 * @param {number} [opts.timeoutMs=120_000]
 * @param {typeof fetch} [opts.fetchFn=fetch]
 */
export async function completeMarkdownFromAnthropic({
  systemPrompt,
  userPrompt,
  env = process.env,
  maxTokens = 4096,
  timeoutMs = 120_000,
  fetchFn = fetch,
}) {
  const { apiKey, model } = resolveAnthropicConfig(env);
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not configured");
  }

  return completeAnthropicText({
    systemPrompt,
    userPrompt,
    apiKey,
    model,
    maxTokens,
    timeoutMs,
    fetchFn,
  });
}
