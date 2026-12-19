import {
  ANTHROPIC_DEFAULT_MODEL,
  completeAnthropicMessages,
  resolveAnthropicConfig,
} from "@buydy/se-anthropic";
import { OPENAI_DEFAULT_MODEL, resolveOpenAiConfig } from "@buydy/se-openai";
import {
  completeOllamaMessages,
  OLLAMA_DEFAULT_BASE_URL,
  OLLAMA_DEFAULT_MODEL,
  resolveOllamaConfig,
} from "@buydy/se-ollama";

/**
 * Declarative registry of supported LLM provider profiles.
 * Adding a new model family or moving to a dedicated GPU host requires only
 * environment variables (`AGENT_LLM_PROVIDER`, `AGENT_LLM_MODEL`, `AGENT_LLM_BASE_URL`).
 */
export const LLM_PROVIDER_PROFILES = Object.freeze({
  ollama: Object.freeze({
    id: "ollama",
    wireProtocol: "openai-chat",
    locality: "local",
    defaultBaseUrl: OLLAMA_DEFAULT_BASE_URL,
    defaultModel: OLLAMA_DEFAULT_MODEL,
    requiresApiKey: false,
  }),
  vllm: Object.freeze({
    id: "vllm",
    wireProtocol: "openai-chat",
    locality: "self-hosted",
    defaultBaseUrl: "http://127.0.0.1:8000",
    defaultModel: "Qwen/Qwen3.5-9B-Instruct",
    requiresApiKey: false,
  }),
  openai: Object.freeze({
    id: "openai",
    wireProtocol: "openai-chat",
    locality: "cloud",
    defaultBaseUrl: "https://api.openai.com",
    defaultModel: OPENAI_DEFAULT_MODEL,
    requiresApiKey: true,
  }),
  openrouter: Object.freeze({
    id: "openrouter",
    wireProtocol: "openai-chat",
    locality: "cloud",
    defaultBaseUrl: "https://openrouter.ai/api",
    defaultModel: "z-ai/glm-5.3-flash:free",
    requiresApiKey: true,
  }),
  deepseek: Object.freeze({
    id: "deepseek",
    wireProtocol: "openai-chat",
    locality: "cloud",
    defaultBaseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-chat",
    requiresApiKey: true,
  }),
  anthropic: Object.freeze({
    id: "anthropic",
    wireProtocol: "anthropic-messages",
    locality: "cloud",
    defaultBaseUrl: "https://api.anthropic.com",
    defaultModel: ANTHROPIC_DEFAULT_MODEL,
    requiresApiKey: true,
  }),
});

export function normalizeLlmProviderId(raw) {
  const clean = String(raw || "")
    .trim()
    .toLowerCase();
  if (!clean) return "";
  if (clean === "local") return "ollama";
  if (clean === "self-hosted" || clean === "vllm-server") return "vllm";
  return LLM_PROVIDER_PROFILES[clean] ? clean : "";
}

/**
 * Instantiate a single provider driver from the registry.
 *
 * @param {string} providerId
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @param {{ model?: string, baseUrl?: string }} [overrides]
 */
export function buildSingleLlmDriver(providerId, env = process.env, overrides = {}) {
  const normalized = normalizeLlmProviderId(providerId) || "ollama";
  const profile = LLM_PROVIDER_PROFILES[normalized];

  if (normalized === "anthropic") {
    const anthropic = resolveAnthropicConfig(env);
    const model = overrides.model || env.AGENT_LLM_MODEL || anthropic.model;
    return {
      provider: "anthropic",
      locality: profile.locality,
      model,
      baseUrl: profile.defaultBaseUrl,
      apiKey: anthropic.apiKey,
      isConfigured: Boolean(anthropic.apiKey),
      completeMessages: (callOpts) =>
        completeAnthropicMessages({
          ...callOpts,
          apiKey: callOpts.apiKey || anthropic.apiKey,
          model: callOpts.model || model,
        }),
    };
  }

  if (normalized === "ollama" || normalized === "vllm") {
    const mergedEnv = {
      ...env,
      ...(overrides.model ? { OLLAMA_MODEL: overrides.model } : {}),
      ...(overrides.baseUrl ? { OLLAMA_BASE_URL: overrides.baseUrl } : {}),
    };
    const ollama = resolveOllamaConfig(mergedEnv);
    return {
      provider: normalized,
      locality: profile.locality,
      model: ollama.model,
      baseUrl: ollama.baseUrl,
      apiKey: ollama.apiKey,
      isConfigured: true,
      completeMessages: (callOpts) =>
        completeOllamaMessages({
          ...callOpts,
          baseUrl: ollama.baseUrl,
          apiKey: ollama.apiKey,
          model: callOpts.model || ollama.model,
          timeoutMs: callOpts.timeoutMs || ollama.timeoutMs,
          allowRemoteHost: ollama.allowRemoteHost,
          allowedHosts: ollama.allowedHosts,
          numCtx: normalized === "ollama" ? ollama.numCtx : undefined,
        }),
    };
  }

  // Cloud OpenAI-compatible providers (`openai`, `openrouter`, `deepseek`)
  const openAiCfg = resolveOpenAiConfig(env);
  const apiKeyByProvider = {
    openai: openAiCfg.apiKey,
    openrouter: (env.OPENROUTER_API_KEY || "").trim(),
    deepseek: (env.DEEPSEEK_API_KEY || "").trim(),
  };
  const apiKey = apiKeyByProvider[normalized] || (env.AGENT_LLM_API_KEY || "").trim();
  const baseUrl = (overrides.baseUrl || env.AGENT_LLM_BASE_URL || profile.defaultBaseUrl)
    .replace(/\/+$/, "")
    .replace(/\/v1$/, "");
  const model =
    overrides.model ||
    env.AGENT_LLM_MODEL ||
    (normalized === "openai" ? openAiCfg.model : profile.defaultModel);
  const host = new URL(baseUrl).hostname.toLowerCase();

  return {
    provider: normalized,
    locality: profile.locality,
    model,
    baseUrl,
    apiKey,
    isConfigured: Boolean(apiKey),
    completeMessages: (callOpts) =>
      completeOllamaMessages({
        ...callOpts,
        baseUrl,
        apiKey: callOpts.apiKey || apiKey,
        model: callOpts.model || model,
        allowRemoteHost: true,
        allowedHosts: [host],
      }),
  };
}
