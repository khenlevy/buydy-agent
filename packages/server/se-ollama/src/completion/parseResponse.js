/**
 * Turn a native `/api/chat` or OpenAI `/v1/chat/completions` reply into the
 * provider-neutral result shape shared with `completeAnthropicMessages`.
 */
import {
  extractInlineToolCalls,
  joinThinking,
  safeParseJsonObject,
  splitThinkBlocks,
} from "./textParsing.js";

/** Structured `tool_calls` → `tool_use` blocks (calls without a function name are dropped). */
export function toToolUseBlocks(rawCalls) {
  if (!Array.isArray(rawCalls)) return [];
  return rawCalls
    .filter((tc) => tc?.function?.name)
    .map((tc, idx) => ({
      type: "tool_use",
      id: tc.id || `call_${idx + 1}`,
      name: tc.function.name,
      input: safeParseJsonObject(tc.function.arguments),
    }));
}

/**
 * @param {Object} opts
 * @param {string} [opts.stopReason] used when there are no tool calls; `undefined`/`null` → "end_turn"
 */
export function packChatResult({
  model,
  stopReason,
  text,
  thinking,
  toolUseBlocks,
  id,
  usage,
  truncated = false,
}) {
  const content = [];
  if (text) content.push({ type: "text", text });
  for (const block of toolUseBlocks) content.push(block);
  return {
    id: id ?? null,
    model,
    stopReason: toolUseBlocks.length > 0 ? "tool_use" : (stopReason ?? "end_turn"),
    content,
    toolUseBlocks,
    text,
    thinking,
    usage: {
      inputTokens: Number(usage?.inputTokens) || 0,
      outputTokens: Number(usage?.outputTokens) || 0,
    },
    truncated: truncated === true,
  };
}

/** Split think blocks and inline tool calls out of the assistant text. */
function parseAssistantText(rawText, fieldThinking) {
  const split = splitThinkBlocks(rawText);
  const { cleanedText, inlineCalls } = extractInlineToolCalls(split.text);
  return {
    text: cleanedText,
    thinking: joinThinking(fieldThinking, split.thinking),
    inlineCalls,
  };
}

function stringOr(value, fallback) {
  return typeof value === "string" ? value : fallback;
}

function uncachedPromptTokens(data) {
  const prompt = Number(data?.prompt_eval_count) || 0;
  const cached = Number(data?.prompt_eval_cached_count) || 0;
  return Math.max(0, prompt - cached);
}

/**
 * Native `/api/chat`: structured calls win (never truncated); otherwise inline
 * calls are used and `done_reason === "length"` marks truncation.
 */
export function parseNativeChatResult(data, fallbackModel) {
  const message = data.message || {};
  const structured = toToolUseBlocks(message.tool_calls);
  const parsed = parseAssistantText(stringOr(message.content, ""), stringOr(message.thinking, ""));
  const hasStructured = structured.length > 0;
  return packChatResult({
    model: stringOr(data.model, fallbackModel),
    stopReason: data.done_reason || "stop",
    text: parsed.text,
    thinking: parsed.thinking,
    toolUseBlocks: hasStructured ? structured : parsed.inlineCalls,
    id: null,
    usage: {
      inputTokens: uncachedPromptTokens(data),
      outputTokens: data.eval_count,
    },
    truncated: !hasStructured && (data.done_reason || "") === "length",
  });
}

const OPENAI_THINKING_FIELDS = ["reasoning", "reasoning_content", "thinking"];

/**
 * OpenAI `/v1/chat/completions`: structured calls win over inline calls; a
 * `finish_reason === "length"` reply without tool calls is truncated.
 */
export function parseOpenAiChatResult(data, fallbackModel) {
  const choice = Array.isArray(data.choices) ? data.choices[0] : null;
  const message = choice?.message || {};
  const fieldThinking = OPENAI_THINKING_FIELDS.map((key) => message[key])
    .filter((value) => typeof value === "string" && value.trim())
    .join("\n\n");
  const parsed = parseAssistantText(stringOr(message.content, ""), fieldThinking);
  const structured = toToolUseBlocks(message.tool_calls);
  const toolUseBlocks = structured.length > 0 ? structured : parsed.inlineCalls;
  return packChatResult({
    model: stringOr(data.model, fallbackModel),
    stopReason: stringOr(choice?.finish_reason, "end_turn"),
    text: parsed.text,
    thinking: parsed.thinking,
    toolUseBlocks,
    id: stringOr(data.id, null),
    usage: {
      inputTokens: data.usage?.prompt_tokens,
      outputTokens: data.usage?.completion_tokens,
    },
    truncated: toolUseBlocks.length === 0 && choice?.finish_reason === "length",
  });
}
