import { createTool } from "./createTool.js";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { upsertTraderThesis } from "../journal/agentTraderJournal.js";

export function createUpsertTraderThesisTool() {
  return createTool({
    name: "upsert_trader_thesis",
    description:
      "Record or update a holding/idea thesis (open, closed, or invalidated). Use real Buydy symbols and one-line reasons; never invent prices.",
    inputSchema: {
      type: "object",
      properties: {
        buydySymbol: { type: "string" },
        side: { type: "string", enum: ["BUY", "SELL"] },
        viewId: { type: "string" },
        dcfQuality: { type: "string", enum: ["HIGH", "LOW", "N/A"] },
        upsidePct: {
          type: "number",
          description: "Stock only. Current DCF upsidePct from models.dcf, not a guessed number.",
        },
        type: {
          type: "string",
          enum: ["stock", "etf"],
          description:
            "stock uses DCF, leverage, earnings, volume, and filings. etf uses expense, yield, return, and concentration.",
        },
        filing: {
          type: "string",
          enum: ["reachable", "unreachable", "none"],
          description: "Whether a filing for this name could be read. Omit if you did not check.",
        },
        signs: {
          type: "object",
          description:
            "Catalog metric id to the number you actually read, up to 40. This is the vector for the question: whatever the catalog says you can use for this stock or ETF. Omit nulls. Use the same ids when comparing two names.",
          additionalProperties: { type: "number" },
        },
        reasonCodes: { type: "array", items: { type: "string" } },
        oneLiner: { type: "string" },
        plannedStopLoss: { type: "number" },
        plannedTakeProfit: { type: "number" },
        status: { type: "string", enum: ["open", "closed", "invalidated"] },
      },
      required: ["buydySymbol", "oneLiner"],
      additionalProperties: false,
    },
    async execute(input = {}, context) {
      return upsertTraderThesis(input, {
        userId: context?.userId || LOCAL_OWNER_USER_ID,
      });
    },
  });
}
