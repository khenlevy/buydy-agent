/**
 * Pure text / JSON helpers for local model replies: safe JSON object parsing,
 * inline `<tool_call>` extraction and `<think>` block splitting.
 */

const INLINE_TOOL_CALL_PATTERN = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g;
const THINK_BLOCK_PATTERN = /<think>([\s\S]*?)<\/think>/g;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Parse a JSON object from a string, or pass a plain object through. Anything else is `{}`.
 *
 * @param {unknown} raw
 * @returns {Object}
 */
export function safeParseJsonObject(raw) {
  if (isPlainObject(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Fallback parser for Qwen / Hermes `<tool_call>{"name":...,"arguments":...}</tool_call>` blocks
 * if a local quantized model emits XML tags in `content` instead of `tool_calls`.
 *
 * @param {string} text
 */
export function extractInlineToolCalls(text) {
  if (typeof text !== "string" || !text.includes("<tool_call>")) {
    return { cleanedText: text || "", inlineCalls: [] };
  }
  const inlineCalls = [];
  let index = 0;
  for (const match of text.matchAll(INLINE_TOOL_CALL_PATTERN)) {
    index += 1;
    const payload = safeParseJsonObject(match[1]);
    if (typeof payload.name === "string" && payload.name.trim()) {
      inlineCalls.push({
        type: "tool_use",
        id: `inline_call_${index}`,
        name: payload.name.trim(),
        input: safeParseJsonObject(payload.arguments ?? payload.input ?? {}),
      });
    }
  }
  const cleanedText = text.replace(INLINE_TOOL_CALL_PATTERN, "").trim();
  return { cleanedText, inlineCalls };
}

/**
 * Pull `<think>...</think>` blocks out of a reply. The remainder is the answer.
 *
 * @param {string} text
 * @returns {{ thinking: string, text: string }}
 */
export function splitThinkBlocks(text) {
  if (typeof text !== "string" || !text.includes("<think>")) {
    return { thinking: "", text: text || "" };
  }
  const parts = [];
  const answer = text
    .replace(THINK_BLOCK_PATTERN, (_match, inner) => {
      const chunk = String(inner || "").trim();
      if (chunk) parts.push(chunk);
      return "";
    })
    .trim();
  return { thinking: parts.join("\n\n"), text: answer };
}

/**
 * Strip `<think>...</think>` blocks from reasoning models while keeping final answer clean.
 *
 * @param {string} text
 */
export function stripThinkBlocks(text) {
  return splitThinkBlocks(text).text;
}

/** Join non-empty thinking fragments with a blank line. */
export function joinThinking(...parts) {
  return parts.filter(Boolean).join("\n\n");
}
