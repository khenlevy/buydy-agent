/** Input schema of screen_stocks_heatmap. */
export const SCREEN_STOCKS_HEATMAP_INPUT_SCHEMA = {
  type: "object",
  properties: {
    viewId: {
      type: "string",
      description:
        "Built-in heatmap view slug or id (e.g. 'top-triage-6m', 'defiant-losers', 'ex-us-banks', 'allied-uranium', 'semiconductors', 'mexico').",
    },
    groupBy: {
      type: "string",
      enum: ["sector", "industry", "company"],
    },
    groupName: {
      type: "string",
      description: "Sector or industry name when groupBy is sector/industry.",
    },
    metrics: {
      type: "array",
      items: { type: "string" },
      description: "Canonical metric ids. Ignored when viewId supplies a fetch plan.",
    },
    filters: {
      type: "array",
      description:
        "Optional raw-metric filter rules: [{ field: 'ValuationDCF_Upside', op: 'gte', value: 0.3 }, { field: 'PriceToEarningsCurrent', op: 'lte', value: 18 }].",
      items: {
        type: "object",
        properties: {
          field: { type: "string" },
          op: {
            type: "string",
            enum: ["eq", "gte", "lte", "gt", "lt", "between", "in", "notIn", "contains"],
          },
          value: {},
        },
        required: ["field", "op", "value"],
      },
    },
    priceRangeFilters: {
      type: "object",
      description:
        "Optional price change % bands by period ('1W','1M','3M','6M','1Y'), e.g. { '1Y': [-60, 0] }.",
    },
    includeCountryIsos: {
      type: "array",
      items: { type: "string" },
      description: "Optional ISO-2 country allowlist (e.g. ['NO','SE','DK','FI'] or ['US']).",
    },
    excludeListingExchanges: {
      type: "array",
      items: { type: "string" },
      description: "Optional exchange suffixes to exclude (e.g. ['US']).",
    },
    includeNameKeywords: {
      type: "array",
      items: { type: "string" },
      description: "Optional company name/ticker keyword filter.",
    },
    dedupeByIsin: {
      type: "boolean",
      description: "Collapse dual listings to primary venue per ISIN.",
    },
    onlyComplete: { type: "boolean" },
    limit: { type: "integer", minimum: 1, maximum: 25 },
    offset: { type: "integer", minimum: 0 },
    rank: {
      type: "boolean",
      description: "Attach opportunityScore and sort desc.",
    },
  },
  additionalProperties: false,
};
