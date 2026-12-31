import {
  assertLoopbackOrAllowedHost,
  OLLAMA_DEFAULT_BASE_URL,
} from "./config.js";
import { chatPost } from "./completion/chatPost.js";
import {
  bearerHeaders,
  FALLBACK_NUM_CTX,
  shouldRetryWithFallbackContext,
  unloadIfContextDiffers,
} from "./completion/modelContext.js";
import { readNativeChatResponse } from "./completion/nativeStream.js";
import {
  parseNativeChatResult,
  parseOpenAiChatResult,
} from "./completion/parseResponse.js";
import {
  buildChatRequest,
  normalizeOllamaBaseUrl,
} from "./completion/requestBody.js";

export {
  toOpenAiMessages,
  toOpenAiToolDefinitions,
} from "./completion/messageTransforms.js";
export {
  extractInlineToolCalls,
  splitThinkBlocks,
  stripThinkBlocks,
} from "./completion/textParsing.js";

/**
 * One AbortController fed by the timeout and the caller's stop signal.
 * Call `dispose()` when the request is done.
 */
function linkAbort(signal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onStop = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onStop, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose() {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onStop);
    },
  };
}

/** Our own deadline, named: a bare "aborted" does not say the model was too slow. */
function modelTimeoutError(timeoutMs, cause) {
  const err = new Error(
    `model_timeout: the local model gave no full answer in ${Math.round(timeoutMs / 1000)}s`,
  );
  err.reason = "model_timeout";
  err.cause = cause;
  return err;
}

function assertCompletionInput({ model, messages }) {
  if (!model?.trim()) {
    throw new Error("Ollama model is required");
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Ollama messages array is required");
  }
}

/**
 * Multi-turn Ollama / OpenAI-compatible chat completion with tool-calling.
 * Returns the exact same shape as `completeAnthropicMessages` so `@buydy/se-agent`
 * can swap providers transparently.
 *
 * @param {Object} opts
 * @param {string} [opts.baseUrl]
 * @param {string} [opts.apiKey]
 * @param {string} opts.model
 * @param {string} [opts.systemPrompt]
 * @param {Array<Object>} opts.messages
 * @param {Array<Object>} [opts.tools]
 * @param {number} [opts.maxTokens=4096]
 * @param {number} [opts.timeoutMs=480000]
 * @param {boolean} [opts.allowRemoteHost=false]
 * @param {Array<string>} [opts.allowedHosts]
 * @param {number} [opts.numCtx] When set, call native `/api/chat` so `options.num_ctx` is honored. `/v1/chat/completions` cannot set it.
 * @param {typeof fetch} [opts.fetchFn] Test seam. The chat call itself defaults to {@link chatPost}.
 * @param {AbortSignal} [opts.signal] Cancels the call when the trader is stopped.
 */
export async function completeOllamaMessages(opts) {
  const {
    baseUrl = OLLAMA_DEFAULT_BASE_URL,
    apiKey = "ollama",
    model,
    systemPrompt,
    messages,
    tools,
    maxTokens = 4096,
    timeoutMs = 480_000,
    allowRemoteHost = false,
    allowedHosts = [],
    think = false,
    numCtx = null,
    responseFormat = null,
    fetchFn = null,
    signal = null,
  } = opts;
  assertCompletionInput({ model, messages });

  const base = normalizeOllamaBaseUrl(baseUrl || OLLAMA_DEFAULT_BASE_URL);
  assertLoopbackOrAllowedHost(base, { allowRemoteHost, allowedHosts });

  const trimmedModel = model.trim();
  const { useNative, endpoint, body } = buildChatRequest({
    base,
    model: trimmedModel,
    systemPrompt,
    messages,
    tools,
    maxTokens,
    think,
    numCtx,
    responseFormat,
  });

  if (useNative) {
    await unloadIfContextDiffers({
      base,
      model: trimmedModel,
      numCtx,
      apiKey,
      fetchFn: fetchFn || fetch,
    });
  }

  const abort = linkAbort(signal, timeoutMs);
  try {
    const resp = await (fetchFn || chatPost)(endpoint, {
      method: "POST",
      headers: bearerHeaders(apiKey, { "content-type": "application/json" }),
      body: JSON.stringify(body),
      signal: abort.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      if (
        shouldRetryWithFallbackContext({
          useNative,
          numCtx,
          status: resp.status,
          errText,
        })
      ) {
        return completeOllamaMessages({ ...opts, numCtx: FALLBACK_NUM_CTX });
      }
      throw new Error(
        `Ollama API error ${resp.status}: ${errText.slice(0, 400)}`,
      );
    }

    return useNative
      ? parseNativeChatResult(await readNativeChatResponse(resp), trimmedModel)
      : parseOpenAiChatResult(await resp.json(), trimmedModel);
  } catch (error) {
    if (abort.timedOut()) throw modelTimeoutError(timeoutMs, error);
    throw error;
  } finally {
    abort.dispose();
  }
}
