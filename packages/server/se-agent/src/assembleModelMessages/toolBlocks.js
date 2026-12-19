// Reads tool rounds and tool_result text out of a chat message list.

/** Indexes of user messages that carry at least one tool_result block. */
export function toolRoundIndexes(messages) {
  const indexes = [];
  messages.forEach((msg, index) => {
    if (msg?.role !== "user" || !Array.isArray(msg.content)) return;
    if (msg.content.some((block) => block?.type === "tool_result")) indexes.push(index);
  });
  return indexes;
}

/** A tool_result's content as text: strings as-is, anything else JSON-encoded. */
export function toolResultText(block) {
  return typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
}

/** JSON.parse that answers null for invalid JSON or a non-object (arrays count as objects). */
export function parseJsonObject(content) {
  let parsed = null;
  try {
    parsed = JSON.parse(content);
  } catch {
    parsed = null;
  }
  return parsed && typeof parsed === "object" ? parsed : null;
}
