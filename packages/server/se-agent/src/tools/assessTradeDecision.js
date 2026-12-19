import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { evaluateEntryDecision } from "../decisions/evaluateEntryDecision.js";
import { createTool } from "./createTool.js";

export function createAssessTradeDecisionTool(provider, broker) {
  return createTool({
    name: "assess_trade_decision",
    description:
      "Deterministic BUY entry check: book (held, same ISIN, working order, add-to-loser), filing window, dollar-volume capacity, sector/country concentration, and thesis delta. Preview re-runs this. Do not preview when ok is false. Sells are not gated here.",
    inputSchema: {
      type: "object",
      properties: {
        buydySymbol: { type: "string" },
        side: { type: "string", enum: ["BUY", "SELL"] },
        quantity: { type: "integer", minimum: 1 },
        limitPrice: { type: "number", minimum: 0.01 },
      },
      required: ["buydySymbol", "side"],
      additionalProperties: false,
    },
    async execute(input = {}, context) {
      return evaluateEntryDecision({
        order: {
          buydySymbol: input.buydySymbol,
          side: input.side,
          quantity: input.quantity,
          limitPrice: input.limitPrice,
        },
        broker,
        provider,
        userId: context?.userId || LOCAL_OWNER_USER_ID,
        limits: context?.riskLimits || {},
      });
    },
  });
}
