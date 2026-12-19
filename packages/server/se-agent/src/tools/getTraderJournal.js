import { createTool } from "./createTool.js";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { JOURNAL_KINDS, listJournalEntries } from "../journal/agentTraderJournal.js";

export function createGetTraderJournalTool() {
  return createTool({
    name: "get_trader_journal",
    description:
      "Drill-down journal (cycles, theses, decisions, outcomes, policy_proposal, recommendations, orders, fills, reviews, lessons). Default: recent cycles, open theses, verified outcomes, and policy proposals. Do not request heatmap dumps. Null realizedPnlUsd is unverified — do not invent P&L.",
    inputSchema: {
      type: "object",
      properties: {
        kinds: {
          type: "array",
          items: { type: "string", enum: [...JOURNAL_KINDS] },
          description: "Optional kind filter.",
        },
        symbol: {
          type: "string",
          description: "Optional TICKER.EXCHANGE filter.",
        },
        since: {
          type: "string",
          description: "Optional ISO timestamp lower bound.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 80,
          description: "Max rows (default 40).",
        },
      },
      additionalProperties: false,
    },
    async execute(input = {}, context) {
      const userId = context?.userId || LOCAL_OWNER_USER_ID;
      if (input.symbol || input.since || (Array.isArray(input.kinds) && input.kinds.length > 0)) {
        return listJournalEntries({
          userId,
          kinds: input.kinds,
          symbol: input.symbol,
          since: input.since,
          limit: input.limit || 40,
        });
      }
      const [cycles, theses, outcomes, proposals] = await Promise.all([
        listJournalEntries({ userId, kinds: ["cycle"], limit: 8 }),
        listJournalEntries({ userId, kinds: ["thesis"], limit: 16 }),
        listJournalEntries({ userId, kinds: ["outcome"], limit: 12 }),
        listJournalEntries({ userId, kinds: ["policy_proposal"], limit: 4 }),
      ]);
      const openTheses = theses.filter((row) => row.payload?.status === "open");
      return [...cycles, ...openTheses, ...outcomes, ...proposals].slice(0, input.limit || 40);
    },
  });
}
