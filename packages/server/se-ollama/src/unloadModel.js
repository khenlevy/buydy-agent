import { resolveOllamaConfig } from "./config.js";
import { bearerHeaders } from "./completion/modelContext.js";

/**
 * Unload the agent's model from Ollama so its RAM is freed and the runner stops.
 *
 * Ollama keeps a model resident after a cycle (`keep_alive: "30m"`), which is why a pause alone
 * does not drop memory. `keep_alive: 0` tells Ollama to evict the model now. The Ollama server
 * stays up (it is a shared local service); only the model is unloaded, so an idle agent holds no
 * GPU or the model's several GB of RAM.
 *
 * Best-effort: a missing or busy Ollama is not an error for the caller.
 *
 * @param {{ env?: NodeJS.ProcessEnv, fetchFn?: typeof fetch }} [options]
 * @returns {Promise<{ unloaded: boolean, reason?: string }>}
 */
export async function unloadOllamaModel({ env = process.env, fetchFn = fetch } = {}) {
  let config;
  try {
    config = resolveOllamaConfig(env);
  } catch (err) {
    return { unloaded: false, reason: err?.code || "ollama_config_invalid" };
  }
  try {
    const res = await fetchFn(`${config.baseUrl}/api/generate`, {
      method: "POST",
      headers: bearerHeaders(config.apiKey, { "content-type": "application/json" }),
      body: JSON.stringify({ model: config.model, keep_alive: 0 }),
    });
    if (!res?.ok) return { unloaded: false, reason: `ollama_http_${res?.status || 0}` };
    return { unloaded: true };
  } catch (err) {
    // Ollama down or unreachable: nothing is loaded, so the goal (no resident model) already holds.
    return { unloaded: false, reason: err?.code || "ollama_unreachable" };
  }
}
