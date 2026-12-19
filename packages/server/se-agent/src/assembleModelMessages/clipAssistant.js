// Clips older assistant prose to 400 chars; tool_use and non-text blocks stay intact.
const OLD_ASSISTANT_TEXT_CHARS = 400;

function clipAssistantText(text) {
  const raw = String(text || "");
  if (raw.length <= OLD_ASSISTANT_TEXT_CHARS) return raw;
  return `${raw.slice(0, OLD_ASSISTANT_TEXT_CHARS).trimEnd()}…`;
}

function clipBlock(block) {
  if (!block || typeof block !== "object") return block;
  if (block.type === "tool_use") return block;
  if (block.type === "text" && typeof block.text === "string") {
    return { ...block, text: clipAssistantText(block.text) };
  }
  return block;
}

export function clipOlderAssistantMessage(msg) {
  if (!msg || msg.role !== "assistant") return msg;
  if (typeof msg.content === "string") {
    return { ...msg, content: clipAssistantText(msg.content) };
  }
  if (!Array.isArray(msg.content)) return msg;
  return { ...msg, content: msg.content.map(clipBlock) };
}
