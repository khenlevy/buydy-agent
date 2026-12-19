import { createTool, requireProviderMethod } from "./createTool.js";
import { attachSessionsToIndexMarkets } from "../sessions/exchangeSessions.js";

function compactTouched(touched) {
  if (!touched || typeof touched !== "object") return null;
  const hits = Object.entries(touched)
    .filter(([, value]) => value === true)
    .map(([key]) => key);
  return hits.length > 0 ? hits : null;
}

function compactIndex(idx) {
  return {
    symbol: idx?.symbol || null,
    name: idx?.name || null,
    lastValue: idx?.lastValue ?? null,
    nearLows: compactTouched(idx?.touched),
  };
}

function compactMarket(market) {
  const indexes = Array.isArray(market?.indexes) ? market.indexes : [];
  return {
    marketCode: market?.marketCode || market?.exchangeCode || null,
    marketName: market?.marketName || market?.exchangeName || null,
    session: market?.session
      ? { isOpen: market.session.isOpen ?? null, known: market.session.known ?? null }
      : null,
    indexes: indexes.slice(0, 4).map(compactIndex),
  };
}

function compactIndexMarkets(payload) {
  if (Array.isArray(payload)) return payload.map(compactMarket);
  if (payload && Array.isArray(payload.markets)) {
    return { ...payload, markets: payload.markets.map(compactMarket) };
  }
  if (payload && typeof payload === "object") return compactMarket(payload);
  return payload;
}

export function createGetMarketIndexesStatusTool(provider) {
  return createTool({
    name: "get_market_indexes_status",
    description:
      "Tracked market indexes from the stocks API: last value, low touches, ETF proxies, timezone, workingHours, and computed session.isOpen. History arrays are omitted unless includeHistory is true.",
    inputSchema: {
      type: "object",
      properties: {
        marketCode: { type: "string" },
        includeHistory: { type: "boolean" },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      requireProviderMethod(provider, "getMarketIndexesStatus");
      const payload = await provider.getMarketIndexesStatus({
        marketCode: input.marketCode,
        includeHistory: input.includeHistory === true,
      });
      return compactIndexMarkets(attachSessionsToIndexMarkets(payload));
    },
  });
}
