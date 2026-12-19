import { createTool } from "./createTool.js";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";

export function createGetExchangeSessionTool() {
  return createTool({
    name: "get_exchange_session",
    description:
      "Whether a Buydy symbol's exchange is open right now (holidays, lunch, early close). Uses the same catalog as the dashboard. Call this before sizing or previewing an order. Unknown exchange suffixes return known:false and do not imply the market is open.",
    inputSchema: {
      type: "object",
      properties: {
        symbols: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 12,
          description: "Buydy symbols such as AAPL.US or TEL.OL",
        },
      },
      required: ["symbols"],
      additionalProperties: false,
    },
    async execute(input = {}) {
      const symbols = Array.isArray(input.symbols) ? input.symbols : [];
      const at = new Date();
      return {
        at: at.toISOString(),
        sessions: symbols.slice(0, 12).map((symbol) => symbolExchangeSession(symbol, at)),
      };
    },
  });
}
