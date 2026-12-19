// Prompt size estimate (four chars per token) and the context budget read from OLLAMA_NUM_CTX.
export const DEFAULT_CONTEXT_TOKENS = 20480;
export const CONTEXT_FIT_RATIO = 0.85;

function blockText(block) {
  if (block == null) return "";
  if (typeof block === "string") return block;
  if (typeof block.text === "string") return block.text;
  if (typeof block.content === "string") return block.content;
  return JSON.stringify(block.content ?? block);
}

function messageText(msg) {
  if (typeof msg?.content === "string") return msg.content;
  if (!Array.isArray(msg?.content)) return "";
  return msg.content.map(blockText).join("\n");
}

export function estimatePromptTokens(messages) {
  const chars = (Array.isArray(messages) ? messages : []).reduce(
    (sum, msg) => sum + messageText(msg).length,
    0
  );
  return Math.ceil(chars / 4);
}

export function contextTokenBudget(env = process.env) {
  const raw = Number(env?.OLLAMA_NUM_CTX);
  const window = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_CONTEXT_TOKENS;
  return Math.floor(window * CONTEXT_FIT_RATIO);
}
