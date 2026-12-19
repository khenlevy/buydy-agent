import { createTool, requireProviderMethod } from "./createTool.js";
import { shapeCompanyDeepDive } from "../shapers/companyDeepDive.js";

const DEFAULT_SECTIONS = ["profile", "listing", "highlights", "valuation", "metrics", "dividends"];

export function createGetCompanyDeepDiveTool(provider) {
  return createTool({
    name: "get_company_deep_dive",
    description:
      "Load 1–5 symbols: profile, calculated metrics + percentiles, DCF/Lynch reason codes, recent dividends, optional financials. Use compact sections.",
    inputSchema: {
      type: "object",
      properties: {
        symbols: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 5,
          description: "Buydy symbols such as AAPL.US",
        },
        sections: {
          type: "array",
          items: { type: "string" },
          description:
            "Subset of profile, listing, highlights, valuation, metrics, dividends, financials, earnings",
        },
      },
      required: ["symbols"],
      additionalProperties: false,
    },
    async execute(input = {}) {
      requireProviderMethod(provider, "getCompanyDeepDive");
      const symbols = (Array.isArray(input.symbols) ? input.symbols : [])
        .map((s) => String(s).trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 5);
      if (symbols.length === 0) {
        throw new Error("symbols is required");
      }
      const sections =
        Array.isArray(input.sections) && input.sections.length ? input.sections : DEFAULT_SECTIONS;

      const details = await provider.getCompanyDeepDive({ symbols, sections });
      const companies = Array.isArray(details)
        ? details
        : Array.isArray(details?.companies)
          ? details.companies
          : [details];

      return {
        companies: companies.map((detail) =>
          detail?.error
            ? { symbol: detail.symbol, error: detail.error }
            : shapeCompanyDeepDive(detail, { sections })
        ),
      };
    },
  });
}
