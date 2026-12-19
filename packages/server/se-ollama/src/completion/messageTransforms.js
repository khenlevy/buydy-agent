/**
 * Pure converters: Anthropic-style tools/messages → OpenAI `/v1/chat/completions`
 * shape → Ollama native `/api/chat` shape.
 */
import { safeParseJsonObject } from "./textParsing.js";

/**
 * Convert Anthropic-style tool definitions (`input_schema`) to OpenAI/Ollama function tools.
 *
 * @param {Array<Object>} [tools]
 */
export function toOpenAiToolDefinitions(tools = []) {
  if (!Array.isArray(tools) || tools.length === 0) return [];
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description || "",
      parameters: tool.input_schema || tool.parameters || { type: "object", properties: {} },
    },
  }));
}

function assistantBlocksToOpenAi(blocks) {
  const textParts = [];
  const toolCalls = [];
  for (const block of blocks) {
    if (block?.type === "text" && typeof block.text === "string" && block.text.trim()) {
      textParts.push(block.text);
    } else if (block?.type === "tool_use") {
      toolCalls.push({
        id: block.id || `call_${toolCalls.length + 1}`,
        type: "function",
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input || {}),
        },
      });
    }
  }
  const assistantMsg = {
    role: "assistant",
    content: textParts.length ? textParts.join("\n") : "",
  };
  if (toolCalls.length > 0) assistantMsg.tool_calls = toolCalls;
  return [assistantMsg];
}

function userBlocksToOpenAi(blocks) {
  const out = [];
  const userTextParts = [];
  for (const block of blocks) {
    if (block?.type === "tool_result") {
      out.push({
        role: "tool",
        tool_call_id: block.tool_use_id || "call_1",
        content:
          typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? {}),
      });
    } else if (block?.type === "text" && typeof block.text === "string") {
      userTextParts.push(block.text);
    }
  }
  if (userTextParts.length > 0) out.push({ role: "user", content: userTextParts.join("\n") });
  return out;
}

const BLOCK_CONVERTERS_BY_ROLE = {
  assistant: assistantBlocksToOpenAi,
  user: userBlocksToOpenAi,
};

/**
 * Convert Anthropic-style conversation messages (with `tool_use` / `tool_result` blocks)
 * into OpenAI/Ollama `/v1/chat/completions` message array.
 *
 * @param {Array<Object>} messages
 * @param {string} [systemPrompt]
 */
export function toOpenAiMessages(messages = [], systemPrompt = "") {
  const out = [];
  if (typeof systemPrompt === "string" && systemPrompt.trim()) {
    out.push({ role: "system", content: systemPrompt.trim() });
  }
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue;
    if (typeof msg.content === "string") {
      out.push({ role: msg.role, content: msg.content });
      continue;
    }
    const convert = Object.hasOwn(BLOCK_CONVERTERS_BY_ROLE, msg.role)
      ? BLOCK_CONVERTERS_BY_ROLE[msg.role]
      : null;
    if (!Array.isArray(msg.content) || !convert) continue;
    out.push(...convert(msg.content));
  }
  return out;
}

function toNativeToolCall(tc, nameById) {
  const name = tc?.function?.name;
  const id = tc?.id;
  if (id && name) nameById.set(id, name);
  return {
    id,
    function: { name, arguments: safeParseJsonObject(tc?.function?.arguments) },
  };
}

/**
 * Convert OpenAI-shaped messages to Ollama native `/api/chat` messages
 * (object tool arguments, `tool_name` on tool results).
 *
 * @param {Array<Object>} openAiMessages
 */
export function toNativeChatMessages(openAiMessages) {
  const nameById = new Map();
  const out = [];
  for (const msg of openAiMessages) {
    if (!msg || typeof msg !== "object") continue;
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
      out.push({
        role: "assistant",
        content: typeof msg.content === "string" ? msg.content : "",
        tool_calls: msg.tool_calls.map((tc) => toNativeToolCall(tc, nameById)),
      });
    } else if (msg.role === "tool") {
      out.push({
        role: "tool",
        content: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content ?? ""),
        tool_call_id: msg.tool_call_id,
        tool_name: nameById.get(msg.tool_call_id) || "",
      });
    } else {
      out.push({
        role: msg.role,
        content: typeof msg.content === "string" ? msg.content : "",
      });
    }
  }
  return out;
}
