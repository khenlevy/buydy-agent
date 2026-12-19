import { createTool } from "./createTool.js";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { getTraderMemory, pruneLessons } from "../journal/agentTraderMemory.js";
import { pruneExpiredAvoidSymbols } from "../policy/updateTraderPolicy.js";

export function createGetTraderMemoryTool() {
  return createTool({
    name: "get_trader_memory",
    description:
      "Fast working memory: equity, halt, open positions/orders, last cycle summary, scorecard, avoid-list, live policy skip rules, nextViewId, lessons (notes only), nextFocus. Prefer this over replaying full journal.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    async execute(_input, context) {
      const memory = await getTraderMemory({
        userId: context?.userId || LOCAL_OWNER_USER_ID,
      });
      if (!memory || typeof memory !== "object") return {};
      return {
        ...memory,
        avoidSymbols: pruneExpiredAvoidSymbols(memory.avoidSymbols || []),
        lessons: pruneLessons(memory.lessons, memory.cycleCount),
      };
    },
  });
}
