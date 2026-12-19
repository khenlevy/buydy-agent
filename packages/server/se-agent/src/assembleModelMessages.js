// Builds the prompt the model sees from the loop's full history: digests old tool rounds, clips old prose.
import { clipOlderAssistantMessage } from "./assembleModelMessages/clipAssistant.js";
import { clipRecentResult } from "./assembleModelMessages/clipRecentResult.js";
import { digestToolResult } from "./assembleModelMessages/digestToolResult.js";
import { toolResultText, toolRoundIndexes } from "./assembleModelMessages/toolBlocks.js";

export {
  CONTEXT_FIT_RATIO,
  DEFAULT_CONTEXT_TOKENS,
  contextTokenBudget,
  estimatePromptTokens,
} from "./assembleModelMessages/promptBudget.js";
export { fitPromptToContext } from "./assembleModelMessages/fitPromptToContext.js";

const RECENT_TOOL_ROUNDS = 2;

function lastAssistantIndex(messages) {
  return messages.findLastIndex((msg) => msg?.role === "assistant");
}

/** Recent rounds keep a clipped result; older rounds become a one-line digest. */
function shapeToolRound(msg, recent) {
  return {
    ...msg,
    content: msg.content.map((block) => {
      if (block?.type !== "tool_result") return block;
      const content = toolResultText(block);
      return { ...block, content: recent ? clipRecentResult(content) : digestToolResult(content) };
    }),
  };
}

/**
 * Prompt sent to the model. The loop keeps the full tool results.
 * Older rounds become a one-line digest so the window holds the latest evidence.
 * Older assistant prose is clipped; the latest reply and tool_use blocks stay intact.
 *
 * @param {Array<Object>} messages
 */
export function assembleModelMessages(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const rounds = new Set(toolRoundIndexes(list));
  const recentRounds = new Set([...rounds].slice(-RECENT_TOOL_ROUNDS));
  const latestAssistant = lastAssistantIndex(list);
  return list.map((msg, index) => {
    const next =
      msg?.role === "assistant" && index !== latestAssistant ? clipOlderAssistantMessage(msg) : msg;
    if (!rounds.has(index) || !Array.isArray(next?.content)) return next;
    return shapeToolRound(next, recentRounds.has(index));
  });
}
