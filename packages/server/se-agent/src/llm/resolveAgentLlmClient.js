import logger from "@buydy/se-logger";
import { isAnthropicConfigured } from "@buydy/se-anthropic";
import { isOpenAiConfigured } from "@buydy/se-openai";
import { isOllamaConfigured } from "@buydy/se-ollama";
import {
  buildSingleLlmDriver,
  LLM_PROVIDER_PROFILES,
  normalizeLlmProviderId,
} from "./llmProviderRegistry.js";

/**
 * Resolves the active LLM client (and optional fallback driver) for `@buydy/se-agent`.
 *
 * Security & Privacy Guard (`AGENT_LLM_PRIVACY_MODE`):
 * - `"strict-local"`: Refuses cloud LLM providers (`anthropic`, `openai`, `openrouter`, `deepseek`),
 *   ensuring prompts and strategy signals never leave local/self-hosted hardware.
 * - `"hybrid"` / `"cloud"`: Allows configured cloud providers and optional failover via `AGENT_LLM_FALLBACK_PROVIDER`.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @param {{ llmProvider?: string, model?: string, baseUrl?: string, fallbackProvider?: string, fallbackModel?: string, privacyMode?: string }} [overrides]
 */
export function resolveAgentLlmClient(env = process.env, overrides = {}) {
  const explicitProvider = normalizeLlmProviderId(overrides.llmProvider || env.AGENT_LLM_PROVIDER);

  let primaryId = explicitProvider;
  if (!primaryId) {
    if (isOllamaConfigured(env) && !isAnthropicConfigured(env)) {
      primaryId = "ollama";
    } else if (isAnthropicConfigured(env)) {
      primaryId = "anthropic";
    } else if (isOpenAiConfigured(env)) {
      primaryId = "openai";
    } else {
      primaryId = "ollama";
    }
  }

  const privacyMode = String(
    overrides.privacyMode ||
      env.AGENT_LLM_PRIVACY_MODE ||
      (primaryId === "ollama" || primaryId === "vllm" ? "strict-local" : "hybrid")
  )
    .trim()
    .toLowerCase();

  const primary = buildSingleLlmDriver(primaryId, env, {
    model: overrides.model,
    baseUrl: overrides.baseUrl,
  });

  if (privacyMode === "strict-local" && primary.locality === "cloud") {
    const err = new Error(
      `Privacy gate blocked cloud LLM provider "${primary.provider}" while AGENT_LLM_PRIVACY_MODE="strict-local".`
    );
    err.code = "LLM_CLOUD_BLOCKED_BY_PRIVACY_MODE";
    throw err;
  }

  const fallbackId = normalizeLlmProviderId(
    overrides.fallbackProvider || env.AGENT_LLM_FALLBACK_PROVIDER
  );

  let fallback = null;
  if (fallbackId && fallbackId !== primary.provider) {
    const candidate = buildSingleLlmDriver(fallbackId, env, {
      model: overrides.fallbackModel || env.AGENT_LLM_FALLBACK_MODEL,
    });
    if (privacyMode === "strict-local" && candidate.locality === "cloud") {
      const err = new Error(
        `Privacy gate blocked cloud fallback LLM "${candidate.provider}" while AGENT_LLM_PRIVACY_MODE="strict-local".`
      );
      err.code = "LLM_CLOUD_FALLBACK_BLOCKED";
      throw err;
    }
    if (candidate.isConfigured) {
      fallback = candidate;
    }
  }

  return {
    provider: primary.provider,
    locality: primary.locality,
    privacyMode,
    model: primary.model,
    baseUrl: primary.baseUrl,
    apiKey: primary.apiKey,
    fallbackProvider: fallback?.provider || null,
    fallbackModel: fallback?.model || null,
    completeMessages: async (callOpts) => {
      try {
        return await primary.completeMessages(callOpts);
      } catch (primaryErr) {
        if (!fallback) throw primaryErr;
        logger.business("[agent-llm] primary-failed-switching-to-fallback", {
          primaryProvider: primary.provider,
          fallbackProvider: fallback.provider,
          error: primaryErr?.message || String(primaryErr),
        });
        return fallback.completeMessages({
          ...callOpts,
          model: fallback.model,
          apiKey: fallback.apiKey,
        });
      }
    },
  };
}

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @param {{ llmProvider?: string }} [overrides]
 */
export function isAgentLlmConfigured(env = process.env, overrides = {}) {
  const requested = normalizeLlmProviderId(overrides.llmProvider || env.AGENT_LLM_PROVIDER);
  if (requested === "ollama" || requested === "vllm") {
    return true;
  }
  if (requested && LLM_PROVIDER_PROFILES[requested]) {
    return buildSingleLlmDriver(requested, env).isConfigured;
  }
  return isOllamaConfigured(env) || isAnthropicConfigured(env) || isOpenAiConfigured(env);
}
