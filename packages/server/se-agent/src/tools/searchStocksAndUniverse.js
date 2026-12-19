import { createTool, requireProviderMethod } from "./createTool.js";

export function createSearchStocksAndUniverseTool(provider) {
  return createTool({
    name: "search_stocks_and_universe",
    description:
      "Search the Buydy stock universe by company name, ticker, or ISIN (returns exact TICKER.EXCHANGE symbols) and/or list all valid Sector and Industry group names in the database.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Search query (at least 2 chars) for company name, ticker, or ISIN (e.g. 'Telenor', 'Lassonde', 'Cameco', 'AAPL').",
        },
        includeSectors: {
          type: "boolean",
          description: "Return all distinct Sector names backed by metrics in the DB.",
        },
        includeIndustries: {
          type: "boolean",
          description: "Return all distinct Industry names backed by metrics in the DB.",
        },
        sector: {
          type: "string",
          description: "Optional sector name to filter industries when includeIndustries=true.",
        },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      requireProviderMethod(provider, "searchStocksAndUniverse");
      if (
        (!input.query || String(input.query).trim().length < 2) &&
        !input.includeSectors &&
        !input.includeIndustries
      ) {
        throw new Error(
          "Provide a search `query` (>= 2 chars), `includeSectors: true`, or `includeIndustries: true`."
        );
      }
      return provider.searchStocksAndUniverse({
        query: input.query ? String(input.query).trim() : undefined,
        includeSectors: input.includeSectors === true,
        includeIndustries: input.includeIndustries === true,
        sector: input.sector ? String(input.sector).trim() : undefined,
      });
    },
  });
}
