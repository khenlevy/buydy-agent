import { upperSymbol } from "./symbols.js";

const TICKER_TOOLS = new Set([
  "get_company_deep_dive",
  "get_company_disclosures",
  "get_metric_peer_evidence",
  "search_stocks_and_universe",
  "describe_metric",
  "get_exchange_session",
]);

const SCREEN_TOOLS = new Set(["screen_stocks_heatmap", "screen_etf_heatmap", "screen_etfs"]);

export function isTickerResearchTool(name) {
  return TICKER_TOOLS.has(name);
}

export function isScreenTool(name) {
  return SCREEN_TOOLS.has(name);
}

export function isGuardedResearchTool(name) {
  return isTickerResearchTool(name) || isScreenTool(name);
}

/** A one-metric question about the open company. It does not start a new research list. */
export function isComparisonScreen(input) {
  if (!input || typeof input !== "object") return false;
  if (typeof input.viewId === "string" && input.viewId.trim()) return false;
  const metrics = Array.isArray(input.metrics) ? input.metrics.filter(Boolean) : [];
  const filters = Array.isArray(input.filters) ? input.filters : [];
  const groupName = typeof input.groupName === "string" && input.groupName.trim();
  if (metrics.length > 0 && metrics.length <= 3 && groupName) return true;
  return filters.length === 1 && Boolean(groupName);
}

export function symbolFromInput(input) {
  if (!input || typeof input !== "object") return null;
  if (input.buydySymbol) return upperSymbol(input.buydySymbol);
  if (input.symbol) return upperSymbol(input.symbol);
  if (Array.isArray(input.symbols) && input.symbols[0]) return upperSymbol(input.symbols[0]);
  return null;
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = stable(value[key]);
        return acc;
      }, {});
  }
  return value ?? null;
}

function sortedStrings(list) {
  return Array.isArray(list) ? [...list].map(String).sort() : [];
}

function screenFingerprint(src) {
  return {
    viewId: src.viewId || null,
    groupName: src.groupName || null,
    includeCountryIsos: src.viewId
      ? []
      : Array.isArray(src.includeCountryIsos)
        ? [...src.includeCountryIsos].sort()
        : [],
    filters: Array.isArray(src.filters) ? src.filters : [],
  };
}

/** The input fields that make two calls of one tool the same question. */
const FINGERPRINT_SHAPES = Object.freeze({
  get_company_deep_dive: (src) => ({
    symbols: (Array.isArray(src.symbols) ? src.symbols : [])
      .map(upperSymbol)
      .filter(Boolean)
      .sort(),
  }),
  get_company_disclosures: (src) => ({ symbol: upperSymbol(src.symbol) }),
  get_metric_peer_evidence: (src) => ({
    symbol: upperSymbol(src.symbol),
    metric: src.metric || null,
    groupBy: src.groupBy || "sector",
    groupName: src.groupName || null,
  }),
  screen_etf_heatmap: (src) => ({
    symbol: upperSymbol(src.symbol),
    labels: sortedStrings(src.labels),
    metrics: sortedStrings(src.metrics),
  }),
});

function fingerprintShape(tool, src) {
  const shape = Object.hasOwn(FINGERPRINT_SHAPES, tool) ? FINGERPRINT_SHAPES[tool] : null;
  if (shape) return shape(src);
  if (isScreenTool(tool)) return screenFingerprint(src);
  return { symbol: symbolFromInput(src) };
}

export function fingerprint(tool, input = {}) {
  const src = input && typeof input === "object" ? input : {};
  return `${tool}:${JSON.stringify(stable(fingerprintShape(tool, src)))}`;
}
