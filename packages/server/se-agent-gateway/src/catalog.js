import { getMetricsForAPI } from "@buydy/iso-business-types";

/**
 * Research surface the agent may ask about.
 * origin "existed" is already on the stocks API.
 * origin "added" is new on /api/v1/agent/v1 so an agent can list and save research.
 * Auth, billing, jobs, and admin are known and not callable.
 */

const NOT_CALLABLE = [
  { method: "*", path: "/api/v1/auth/*", reason: "Sign-in and account. Not a research operation." },
  { method: "*", path: "/api/v1/billing/*", reason: "Payments. Not a research operation." },
  { method: "*", path: "/api/v1/jobs/*", reason: "Scanner job control. Not a research operation." },
  {
    method: "*",
    path: "/api/v1/job-types/*",
    reason: "Job catalog for operators. Not a research operation.",
  },
  { method: "*", path: "/api/v1/admin/users/*", reason: "User admin. Not a research operation." },
  { method: "*", path: "/api/v1/eodhd-usage/*", reason: "Vendor quota. Not a research operation." },
  {
    method: "*",
    path: "/api/v1/model-scores/*",
    reason: "Shadow score tracking for operators. Unproven, so not research data.",
  },
  {
    method: "*",
    path: "/api/v1/usage-analytics/*",
    reason: "Product analytics. Not a research operation.",
  },
  {
    method: "POST",
    path: "/api/v1/agent/chat",
    reason: "Old in-app chat. Use the gateway tools instead.",
  },
];

export const RESEARCH_ENDPOINTS = [
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/stocks/large-cap",
    topic: "stocks",
    kind: "list",
    reads: "exchange_symbols",
    description: "Large-cap symbols for a universe list.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/stocks/large-cap/filters",
    topic: "stocks",
    kind: "list",
    reads: "exchange_symbols",
    description: "Filter options for the large-cap list.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/stocks/autocomplete",
    topic: "stocks",
    kind: "list",
    reads: "fundamentals",
    description: "Resolve a name, ticker, or ISIN to TICKER.EXCHANGE.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/stocks/large-cap/stats",
    topic: "stocks",
    kind: "list",
    reads: "metrics",
    description: "Counts for the large-cap universe.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/stocks/large-cap/sectors",
    topic: "stocks",
    kind: "list",
    reads: "fundamentals",
    description: "Sector names on the large-cap list.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/stocks/large-cap/industries",
    topic: "stocks",
    kind: "list",
    reads: "fundamentals",
    description: "Industry names on the large-cap list.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/stocks/:symbol",
    topic: "stocks",
    kind: "read",
    reads: "fundamentals,metrics,dividends,technicals",
    description: "One company: profile, metrics, valuation, dividends.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap",
    topic: "stocks-heatmap",
    kind: "query",
    reads: "metrics,fundamentals",
    description: "Heatmap rows with raw values and peer percentiles.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap/sectors",
    topic: "stocks-heatmap",
    kind: "list",
    reads: "metrics",
    description: "Sectors that have stored metrics.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap/industries",
    topic: "stocks-heatmap",
    kind: "list",
    reads: "metrics",
    description: "Industries that have stored metrics. Optional sector.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap/available",
    topic: "stocks-heatmap",
    kind: "list",
    reads: "metrics",
    description: "Metric ids the heatmap can rank.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap/peer-evidence",
    topic: "stocks-heatmap",
    kind: "read",
    reads: "metrics",
    description: "One symbol's rank inside a sector or industry for one metric.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap/peer-coverage",
    topic: "stocks-heatmap",
    kind: "list",
    reads: "metrics",
    description: "Which sectors or industries have a usable peer sample for a metric.",
  },
  {
    origin: "existed",
    method: "POST",
    path: "/api/v1/metrics/heatmap/price-range/filter",
    topic: "stocks-heatmap",
    kind: "query",
    reads: "metrics",
    description: "Filter symbols by a stored price-change band.",
  },
  {
    origin: "existed",
    method: "POST",
    path: "/api/v1/metrics/heatmap/price-range/bulk",
    topic: "stocks-heatmap",
    kind: "query",
    reads: "metrics",
    description: "Price-change bands for many symbols.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap/price-range/position/:symbol",
    topic: "stocks-heatmap",
    kind: "read",
    reads: "metrics",
    description: "Where one symbol sits in its price-change range.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/metrics/heatmap/views",
    topic: "views",
    kind: "list",
    reads: "saved views",
    description: "System stock heatmap views plus the caller's saved views.",
  },
  {
    origin: "existed",
    method: "POST",
    path: "/api/v1/metrics/heatmap/views",
    topic: "views",
    kind: "create",
    writes: "saved stock heatmap view",
    description: "Save a stock heatmap view to rerun. Same body as the web UI. Capped per user.",
  },
  {
    origin: "existed",
    method: "PUT",
    path: "/api/v1/metrics/heatmap/views/:id",
    topic: "views",
    kind: "update",
    writes: "saved stock heatmap view",
    description: "Update one saved stock heatmap view.",
  },
  {
    origin: "existed",
    method: "DELETE",
    path: "/api/v1/metrics/heatmap/views/:id",
    topic: "views",
    kind: "delete",
    writes: "saved stock heatmap view",
    description: "Delete one saved stock heatmap view.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/etf/heatmap/meta",
    topic: "etf",
    kind: "list",
    reads: "etf_metrics",
    description: "ETF heatmap metric ids and label ids.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/etf/heatmap",
    topic: "etf",
    kind: "query",
    reads: "etf_catalog,etf_label_percentiles",
    description: "Compare ETFs inside category labels.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/etf/screener/meta",
    topic: "etf",
    kind: "list",
    reads: "etf_metrics",
    description: "Fields the ETF screener can filter.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/etf/screener",
    topic: "etf",
    kind: "query",
    reads: "etf_catalog,etf_metrics",
    description: "Filter ETFs by raw fields.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/etf/labels",
    topic: "etf",
    kind: "list",
    reads: "etf_catalog",
    description: "ETF category labels.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/etf/views",
    topic: "views",
    kind: "list",
    reads: "saved views",
    description: "Saved ETF screener views.",
  },
  {
    origin: "existed",
    method: "POST",
    path: "/api/v1/etf/views",
    topic: "views",
    kind: "create",
    writes: "saved ETF view",
    description: "Save an ETF screener view to rerun.",
  },
  {
    origin: "existed",
    method: "PUT",
    path: "/api/v1/etf/views/:id",
    topic: "views",
    kind: "update",
    writes: "saved ETF view",
    description: "Update one saved ETF view.",
  },
  {
    origin: "existed",
    method: "DELETE",
    path: "/api/v1/etf/views/:id",
    topic: "views",
    kind: "delete",
    writes: "saved ETF view",
    description: "Delete one saved ETF view.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/indexes/markets",
    topic: "markets",
    kind: "list",
    reads: "tracked_indexes",
    description: "Tracked markets.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/indexes/markets/all",
    topic: "markets",
    kind: "list",
    reads: "tracked_indexes",
    description: "Every market and its indexes, including session and low-touch flags.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/indexes/markets/:marketCode",
    topic: "markets",
    kind: "read",
    reads: "tracked_indexes",
    description: "One market's indexes.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/indexes/views",
    topic: "views",
    kind: "list",
    reads: "saved views",
    description: "Saved index-board views.",
  },
  {
    origin: "existed",
    method: "POST",
    path: "/api/v1/indexes/views",
    topic: "views",
    kind: "create",
    writes: "saved index view",
    description: "Save an index-board view.",
  },
  {
    origin: "existed",
    method: "PUT",
    path: "/api/v1/indexes/views/:id",
    topic: "views",
    kind: "update",
    writes: "saved index view",
    description: "Update one saved index view.",
  },
  {
    origin: "existed",
    method: "DELETE",
    path: "/api/v1/indexes/views/:id",
    topic: "views",
    kind: "delete",
    writes: "saved index view",
    description: "Delete one saved index view.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/agent/disclosures",
    topic: "filings",
    kind: "list",
    reads: "market_disclosures,disclosure_fundamentals",
    description:
      "Filings for a symbol, company key, or region. Optional publishedAfter keeps publishedAt after that instant, usually metrics.asOf. Read access and reasonCode.",
  },
  {
    origin: "existed",
    method: "GET",
    path: "/api/v1/agent/portfolio",
    topic: "portfolio",
    kind: "read",
    reads: "agent_paper_trades",
    description: "Paper portfolio for the signed-in user.",
  },
  {
    origin: "existed",
    method: "POST",
    path: "/api/v1/ranking/calculate",
    topic: "stocks-heatmap",
    kind: "query",
    reads: "metrics",
    description: "Deterministic rank of supplied rows. evaluate_goal uses this plus risk ceilings.",
  },
  {
    origin: "added",
    method: "GET",
    path: "/api/v1/agent/v1/catalog",
    topic: "catalog",
    kind: "list",
    reads: "none",
    description:
      "This context interface. Endpoints, collections, and views, each marked existed or added.",
  },
  {
    origin: "added",
    method: "GET",
    path: "/api/v1/agent/v1/research",
    topic: "research",
    kind: "list",
    reads: "agent_trader_memory",
    description: "The two saved ideas, their readings, and the next question.",
  },
  {
    origin: "added",
    method: "GET",
    path: "/api/v1/agent/v1/research/:symbol",
    topic: "research",
    kind: "read",
    reads: "agent_trader_memory",
    description: "One saved idea.",
  },
  {
    origin: "added",
    method: "POST",
    path: "/api/v1/agent/v1/research",
    topic: "research",
    kind: "create",
    writes: "agent_trader_memory.opportunities",
    description: "Save one evaluated idea. The better two stay. The weaker notes are dropped.",
  },
  {
    origin: "added",
    method: "DELETE",
    path: "/api/v1/agent/v1/research/:symbol",
    topic: "research",
    kind: "delete",
    writes: "agent_trader_memory.opportunities",
    description: "Drop one saved idea from the slate.",
  },
];

export const RESEARCH_COLLECTIONS = [
  {
    origin: "existed",
    name: "metrics",
    topic: "stocks-heatmap",
    description: "Computed metrics, percentiles, valuation models. A missing key was not stored.",
  },
  {
    origin: "existed",
    name: "fundamentals",
    topic: "stocks",
    description: "Issuer profile, highlights, and statements.",
  },
  {
    origin: "existed",
    name: "dividends",
    topic: "stocks",
    description: "Dividend history and yield.",
  },
  {
    origin: "existed",
    name: "technicals",
    topic: "stocks",
    description: "Vendor snapshot of moving averages and 52-week range. Not a live quote.",
  },
  {
    origin: "existed",
    name: "exchange_symbols",
    topic: "stocks",
    description: "Symbols per exchange, including large-cap membership.",
  },
  {
    origin: "existed",
    name: "exchanges",
    topic: "markets",
    description: "Exchange metadata for the session clock.",
  },
  {
    origin: "existed",
    name: "tracked_indexes",
    topic: "markets",
    description: "Index last close, low touches, and ETF proxies.",
  },
  {
    origin: "existed",
    name: "etf_catalog",
    topic: "etf",
    description: "US-listed ETF identity and labels.",
  },
  {
    origin: "existed",
    name: "etf_metrics",
    topic: "etf",
    description: "Fund metrics such as expense ratio, yield, and returns.",
  },
  {
    origin: "existed",
    name: "etf_label_percentiles",
    topic: "etf",
    description: "Peer percentiles inside an ETF label.",
  },
  {
    origin: "existed",
    name: "etf_label_metric_aggregates",
    topic: "etf",
    description: "Label-level aggregates for the ETF heatmap.",
  },
  {
    origin: "existed",
    name: "market_disclosures",
    topic: "filings",
    description: "Canonical filings. companyKey, publishedAt, attachments.",
  },
  {
    origin: "existed",
    name: "disclosure_fundamentals",
    topic: "filings",
    description:
      "Figures extracted from filings for tracked issuers. Empty when extraction does not apply.",
  },
  {
    origin: "existed",
    name: "disclosure_source_state",
    topic: "filings",
    description: "Ingestion cursors. Not a filing body.",
  },
  {
    origin: "existed",
    name: "disclosure_extraction_traces",
    topic: "filings",
    description: "Extraction attempts. Not a metric.",
  },
  {
    origin: "existed",
    name: "agent_trader_memory",
    topic: "research",
    description: "Working memory: the two ideas, next question, positions, policy.",
  },
  {
    origin: "existed",
    name: "agent_trader_journal",
    topic: "research",
    description: "Append-only cycle and thesis notes.",
  },
  {
    origin: "existed",
    name: "agent_paper_trades",
    topic: "portfolio",
    description: "Paper fills for the signed-in user.",
  },
  {
    origin: "existed",
    name: "jobs",
    topic: "ops",
    callable: false,
    description: "Scanner jobs. Not for research.",
  },
  {
    origin: "existed",
    name: "cycled_list_status",
    topic: "ops",
    callable: false,
    description: "Whether the scanner cycle is paused. Not for research.",
  },
  {
    origin: "existed",
    name: "eodhd_api_usage",
    topic: "ops",
    callable: false,
    description: "Vendor quota. Not for research.",
  },
  {
    origin: "existed",
    name: "eodhd_http_cache",
    topic: "ops",
    callable: false,
    description: "HTTP cache. Not for research.",
  },
];

function text(value) {
  return String(value || "").toLowerCase();
}

const STOPWORDS = new Set(["the", "a", "an", "for", "of", "on", "in", "to", "and"]);

/** Exact research routes the trader is allowed to call. */
export const TRADER_ROUTE_TOOL_MAP = Object.freeze({
  "GET /api/v1/stocks/:symbol": "get_company_deep_dive",
  "GET /api/v1/agent/disclosures": "get_company_disclosures",
  "GET /api/v1/metrics/heatmap/peer-evidence": "get_metric_peer_evidence",
});

function routeKey(endpoint) {
  return `${String(endpoint?.method || "").toUpperCase()} ${endpoint?.path || ""}`;
}

function ruleCovers(rule, endpoint) {
  const method = String(endpoint?.method || "").toUpperCase();
  const ruleMethod = String(rule?.method || "").toUpperCase();
  if (ruleMethod !== "*" && ruleMethod !== method) return false;
  const rulePath = String(rule?.path || "");
  const endpointPath = String(endpoint?.path || "");
  if (rulePath.endsWith("/*")) {
    const prefix = rulePath.slice(0, -1);
    return endpointPath === rulePath.slice(0, -2) || endpointPath.startsWith(prefix);
  }
  return endpointPath === rulePath;
}

function isNotCallableEndpoint(endpoint) {
  return NOT_CALLABLE.some((rule) => ruleCovers(rule, endpoint));
}

/**
 * The trader tool for a catalog route. Not-callable routes and unmapped routes are null.
 *
 * @param {{ method?: string, path?: string }} endpoint
 * @returns {string|null}
 */
export function resolveTraderTool(endpoint) {
  if (!endpoint || isNotCallableEndpoint(endpoint)) return null;
  return TRADER_ROUTE_TOOL_MAP[routeKey(endpoint)] || null;
}

function normalizePhrase(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function queryTokens(value) {
  return normalizePhrase(value)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

function endpointTokens(endpoint) {
  const pathTokens = String(endpoint?.path || "")
    .split("/")
    .flatMap((segment) => queryTokens(segment.replace(/^:/, "")));
  return new Set([
    ...queryTokens(endpoint?.topic),
    ...pathTokens,
    ...queryTokens(endpoint?.description),
  ]);
}

function endpointMatchesTokens(endpoint, tokens) {
  const haystack = endpointTokens(endpoint);
  return tokens.every((token) => haystack.has(token));
}

/**
 * True when the phrase is a stock metric id, key, label, or display name.
 * A stored null for that metric is not a missing API.
 *
 * @param {string} topic
 */
export function isKnownMetricTopic(topic) {
  const phrase = normalizePhrase(topic);
  if (!phrase) return false;
  return getMetricsForAPI().some((metric) => {
    if (metric.enabled === false) return false;
    return [metric.id, metric.key, metric.label, metric.displayName].some(
      (field) => normalizePhrase(field) === phrase
    );
  });
}

function strictResult(input, resolution, endpoints, traderTool, matchedEndpoint) {
  return {
    asked: input.question || input.topic || null,
    endpoints,
    resolution,
    traderTool,
    matchedEndpoint,
  };
}

function discoverCatalogStrict(input) {
  const tokens = queryTokens(input.topic || input.question);
  if (tokens.length === 0) {
    return strictResult(input, "EMPTY_QUERY", [], null, null);
  }
  const matches = RESEARCH_ENDPOINTS.filter(
    (endpoint) => !isNotCallableEndpoint(endpoint) && endpointMatchesTokens(endpoint, tokens)
  );
  if (matches.length === 0) {
    return strictResult(input, "CATALOG_MISS", [], null, null);
  }
  const tools = matches.map((endpoint) => resolveTraderTool(endpoint));
  const uniqueTools = [...new Set(tools)];
  if (uniqueTools.length === 1 && uniqueTools[0]) {
    return strictResult(
      input,
      "MAPPED_TOOL",
      matches,
      uniqueTools[0],
      matches.length === 1 ? matches[0] : null
    );
  }
  if (matches.length === 1) {
    return strictResult(input, "TOOL_UNMAPPED", matches, null, matches[0]);
  }
  return strictResult(input, "AMBIGUOUS_MATCH", matches, null, null);
}

export function discoverCatalog(input = {}) {
  if (input.strict === true) return discoverCatalogStrict(input);
  const topic = text(input.topic || input.question);
  const endpoints = topic
    ? RESEARCH_ENDPOINTS.filter(
        (row) =>
          text(row.topic).includes(topic) ||
          text(row.path).includes(topic) ||
          text(row.description).includes(topic)
      )
    : RESEARCH_ENDPOINTS;
  const collections = topic
    ? RESEARCH_COLLECTIONS.filter(
        (row) =>
          text(row.topic).includes(topic) ||
          text(row.name).includes(topic) ||
          text(row.description).includes(topic)
      )
    : RESEARCH_COLLECTIONS;
  const matchedEndpoints = endpoints.length ? endpoints : RESEARCH_ENDPOINTS;
  const matchedCollections = collections.length ? collections : RESEARCH_COLLECTIONS;
  return {
    asked: input.question || input.topic || null,
    notCallable: NOT_CALLABLE,
    counts: {
      endpoints: matchedEndpoints.length,
      existed: matchedEndpoints.filter((row) => row.origin === "existed").length,
      added: matchedEndpoints.filter((row) => row.origin === "added").length,
      collections: matchedCollections.length,
    },
    endpoints: matchedEndpoints,
    collections: matchedCollections,
    next: "Use a catalog metric id only after describe_metric. Create a saved view only when you will rerun the same filters. A null field is not a zero.",
  };
}
