import { discoverCatalog } from "@buydy/se-agent-gateway";
import { createTool } from "./createTool.js";

export function createAskBuydyInterfaceTool() {
  return createTool({
    name: "ask_buydy_interface",
    description:
      "Ask what Buydy can answer. Pass the question you are investigating. Returns the goal, the matching feature (Stocks Heatmap, ETF Heatmap, ETF Screener, Global markets), the API endpoints, and the Mongo collections behind them. Call this before the first screen.",
    inputSchema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "The question you want Buydy to answer this cycle.",
        },
        topic: {
          type: "string",
          description:
            "Optional focus: features, stocks-heatmap, etf-heatmap, etf-screener, markets, filings, endpoints, collections, goal.",
        },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      return discoverCatalog(input);
    },
  });
}
