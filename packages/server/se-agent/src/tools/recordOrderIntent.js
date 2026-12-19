import { createTool } from "./createTool.js";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { insertJournalEntry } from "../journal/agentTraderJournal.js";

export function createRecordOrderIntentTool() {
  return createTool({
    name: "record_order_intent",
    description:
      "Persist a compact order intent (preview, skip, hold, trim) for the journal when you decided not to call preview_limit_order. Do not store heatmap rows.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["preview", "place", "hold", "trim", "skip"] },
        buydySymbol: { type: "string" },
        oneLiner: { type: "string" },
        lesson: {
          type: "string",
          description: "Optional one-line lesson for working memory.",
        },
        nextFocus: {
          type: "string",
          description: "Optional next-cycle focus line for working memory.",
        },
      },
      required: ["type", "oneLiner"],
      additionalProperties: false,
    },
    async execute(input = {}, context) {
      const userId = context?.userId || LOCAL_OWNER_USER_ID;
      const kind =
        input.type === "place"
          ? "order"
          : input.type === "hold" || input.type === "trim"
            ? "review"
            : "recommendation";
      const entry = await insertJournalEntry(
        {
          kind,
          buydySymbol: input.buydySymbol,
          payload: {
            status: input.type,
            thesis: input.oneLiner,
            nextFocus: input.nextFocus || null,
          },
        },
        { userId }
      );
      if (input.lesson) {
        await insertJournalEntry(
          {
            kind: "lesson",
            buydySymbol: input.buydySymbol,
            payload: { tag: input.type, text: input.oneLiner, lesson: input.lesson },
          },
          { userId }
        );
      }
      return entry;
    },
  });
}
