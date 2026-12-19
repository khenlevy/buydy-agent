/**
 * Build the HTTP request (endpoint + JSON body) for one completion, for either
 * the native `/api/chat` endpoint (honors num_ctx) or `/v1/chat/completions`.
 */
import { NATIVE_MIN_NUM_CTX } from "./modelContext.js";
import {
  toNativeChatMessages,
  toOpenAiMessages,
  toOpenAiToolDefinitions,
} from "./messageTransforms.js";

export function normalizeOllamaBaseUrl(baseUrl) {
  return String(baseUrl).replace(/\/+$/, "").replace(/\/v1$/, "");
}

export function shouldUseNativeChat(numCtx) {
  return Number.isFinite(Number(numCtx)) && Number(numCtx) >= NATIVE_MIN_NUM_CTX;
}

function resolveSchema(responseFormat) {
  return responseFormat && typeof responseFormat === "object" && !Array.isArray(responseFormat)
    ? responseFormat
    : null;
}

function buildPromptMessages({ messages, systemPrompt, think }) {
  const openAiMessages = toOpenAiMessages(messages, systemPrompt);
  if (!think && openAiMessages.length > 0 && openAiMessages[0].role === "system") {
    openAiMessages[0].content = `/no_think\n${openAiMessages[0].content}`;
  }
  return openAiMessages;
}

function buildNativeBody({ model, openAiMessages, think, temperature, numCtx, maxTokens }) {
  return {
    model,
    messages: toNativeChatMessages(openAiMessages),
    stream: true,
    think: Boolean(think),
    shift: true,
    keep_alive: "30m",
    options: {
      temperature,
      num_ctx: Math.round(Number(numCtx)),
      num_predict: maxTokens,
    },
  };
}

function buildOpenAiBody({ model, openAiMessages, think, temperature, maxTokens }) {
  return {
    model,
    messages: openAiMessages,
    temperature,
    max_tokens: maxTokens,
    stream: false,
    think: Boolean(think),
  };
}

function applyTools(body, openAiTools, useNative) {
  if (openAiTools.length === 0) return;
  body.tools = openAiTools;
  if (!useNative) body.tool_choice = "auto";
}

function applyResponseFormat(body, { schema, responseFormat, hasTools, useNative }) {
  if (schema) {
    if (useNative) body.format = schema;
    else
      body.response_format = {
        type: "json_schema",
        json_schema: { name: "trader_turn", schema },
      };
  } else if (!hasTools && responseFormat === "json") {
    if (useNative) body.format = "json";
    else body.response_format = { type: "json_object" };
  }
}

/**
 * @param {Object} opts
 * @param {string} opts.base normalized base URL (no trailing slash, no `/v1`)
 * @param {string} opts.model trimmed model name
 * @returns {{ useNative: boolean, endpoint: string, body: Object }}
 */
export function buildChatRequest({
  base,
  model,
  systemPrompt,
  messages,
  tools,
  maxTokens,
  think,
  numCtx,
  responseFormat,
}) {
  const useNative = shouldUseNativeChat(numCtx);
  const openAiMessages = buildPromptMessages({ messages, systemPrompt, think });
  const openAiTools = toOpenAiToolDefinitions(tools);
  const schema = resolveSchema(responseFormat);
  const temperature = schema ? 0 : 0.1;
  const bodyInput = {
    model,
    openAiMessages,
    think,
    temperature,
    numCtx,
    maxTokens,
  };
  const body = useNative ? buildNativeBody(bodyInput) : buildOpenAiBody(bodyInput);
  applyTools(body, openAiTools, useNative);
  applyResponseFormat(body, {
    schema,
    responseFormat,
    hasTools: openAiTools.length > 0,
    useNative,
  });
  const endpoint = useNative ? `${base}/api/chat` : `${base}/v1/chat/completions`;
  return { useNative, endpoint, body };
}
