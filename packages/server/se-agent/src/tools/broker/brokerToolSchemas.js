const BUYDY_SYMBOL_PROPERTY = {
  type: "string",
  description: "Canonical Buydy symbol in TICKER.EXCHANGE format (e.g. AAPL.US, TEL.OL).",
};

export const ACCOUNT_INPUT_SCHEMA = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

export const SIZING_INPUT_SCHEMA = {
  type: "object",
  properties: {
    buydySymbol: BUYDY_SYMBOL_PROPERTY,
    side: { type: "string", enum: ["BUY", "SELL"] },
    limitPrice: {
      type: "number",
      minimum: 0.01,
      description: "Target entry limit price.",
    },
    fairValue: {
      type: "number",
      description:
        "Optional DCF or Lynch fairValue to compute margin of safety and take-profit target.",
    },
    stopLossPct: {
      type: "number",
      description: "Stop-loss distance in % from limitPrice (default 7%).",
    },
    takeProfitPct: {
      type: "number",
      description:
        "Take-profit distance in % from limitPrice if fairValue is not used (default 15%).",
    },
    maxRiskPctOfEquity: {
      type: "number",
      description:
        "Max % of total account equity to risk on this trade's stop-loss (default 1.0%).",
    },
    maxPositionWeightPct: {
      type: "number",
      description: "Max % of total account equity allocated to this position (default 5.0%).",
    },
    trimPct: {
      type: "number",
      description:
        "Optional % of held shares to sell when side is SELL (e.g. 50 for half, omit or 100 for full exit).",
    },
    thesis: {
      type: "string",
      description: "Investment thesis citing metrics/percentiles.",
    },
  },
  required: ["buydySymbol", "limitPrice"],
  additionalProperties: false,
};

export const INSTRUMENT_INPUT_SCHEMA = {
  type: "object",
  properties: {
    buydySymbol: BUYDY_SYMBOL_PROPERTY,
    isin: {
      type: "string",
      description: "Optional ISIN for exact cross-border match.",
    },
    currency: {
      type: "string",
      description: "Optional ISO currency code (USD, NOK, GBP).",
    },
  },
  required: ["buydySymbol"],
  additionalProperties: false,
};

/** Shared by preview_limit_order and place_limit_order so the two can never drift apart. */
export const LIMIT_ORDER_INPUT_SCHEMA = {
  type: "object",
  properties: {
    buydySymbol: {
      type: "string",
      description: "Buydy symbol in TICKER.EXCHANGE format (e.g. AAPL.US).",
    },
    side: { type: "string", enum: ["BUY", "SELL"] },
    quantity: { type: "integer", minimum: 1 },
    limitPrice: { type: "number", minimum: 0.01 },
    stopLossPrice: {
      type: "number",
      description: "Server-side bracket stop-loss price (below limitPrice for BUY).",
    },
    takeProfitPrice: {
      type: "number",
      description: "Optional server-side bracket take-profit limit price.",
    },
    referencePrice: {
      type: "number",
      description: "Latest observed market price for slippage collar validation.",
    },
    thesis: {
      type: "string",
      description: "Concise investment rationale citing metrics/percentiles checked.",
    },
  },
  required: ["buydySymbol", "side", "quantity", "limitPrice", "thesis"],
  additionalProperties: false,
};
