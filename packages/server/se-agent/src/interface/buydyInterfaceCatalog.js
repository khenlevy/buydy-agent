const GOAL =
  "Find a stock or ETF opportunity to make money at medium risk and high probability, using only signs that Buydy actually stores. Several signs must agree. A missing price, volume, or filing is not a sign.";

const FEATURES = [
  {
    id: "stocks-heatmap",
    name: "Stocks Heatmap",
    summary:
      "Ranks the large-cap universe by metric percentiles. Built-in views and one-off filters (country, sector, price band, raw metric rules). Tool: screen_stocks_heatmap. Omit viewId and pass filters to build a view for this question.",
  },
  {
    id: "etf-heatmap",
    name: "ETF Heatmap",
    summary:
      "Compares US-listed ETFs inside category labels (large-cap, dividend, and others from meta) using peer percentiles. Tool: screen_etf_heatmap. Call onlyMeta when you do not know the label ids.",
  },
  {
    id: "etf-screener",
    name: "ETF Screener",
    summary:
      "Filters the ETF catalog by raw fields rather than peer percentiles. Tool: screen_etfs. Use it when the heatmap groups are the wrong shape for the question.",
  },
  {
    id: "markets",
    name: "Global markets",
    summary:
      "Tracked indexes by country, last value, whether they are near a multi-horizon low, and whether that cash session is open. Tool: get_market_indexes_status. Confirm a symbol with get_exchange_session before any order.",
  },
];

const ENDPOINTS = [
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/metrics/heatmap",
    description:
      "Stock heatmap rows: percentiles and raw metrics for a sector, industry, or the fetched pool. Query: groupBy, groupName, metrics, onlyComplete, limit.",
  },
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/metrics/heatmap/sectors",
    description: "Sector names that have metrics in the database.",
  },
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/metrics/heatmap/industries",
    description: "Industry names. Optional sector query.",
  },
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/metrics/heatmap/available",
    description: "Metric ids the heatmap can rank.",
  },
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/metrics/heatmap/views",
    description:
      "Saved stock heatmap views for the dashboard user. A cycle does not need one; filters on screen_stocks_heatmap are the view for the question.",
  },
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/metrics/heatmap/peer-evidence",
    description:
      "Why a symbol has its sector or industry percentile: sample size, rank, top and bottom peers.",
  },
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/stocks/autocomplete",
    description: "Resolve a name, ticker, or ISIN to TICKER.EXCHANGE.",
  },
  {
    id: "stocks-heatmap",
    method: "GET",
    path: "/api/v1/stocks/:symbol",
    description:
      "Company deep dive: profile, listing, highlights, valuation models, metrics, dividends. Sections are chosen by the caller.",
  },
  {
    id: "etf-heatmap",
    method: "GET",
    path: "/api/v1/etf/heatmap/meta",
    description: "ETF heatmap metric ids and category label ids.",
  },
  {
    id: "etf-heatmap",
    method: "GET",
    path: "/api/v1/etf/heatmap",
    description: "ETF heatmap groups and members for the requested labels.",
  },
  {
    id: "etf-screener",
    method: "GET",
    path: "/api/v1/etf/screener/meta",
    description: "Fields the ETF screener can filter.",
  },
  {
    id: "etf-screener",
    method: "GET",
    path: "/api/v1/etf/screener",
    description: "ETF rows matching screener filters.",
  },
  {
    id: "etf-screener",
    method: "GET",
    path: "/api/v1/etf/labels",
    description: "ETF category labels used by the heatmap and screener.",
  },
  {
    id: "markets",
    method: "GET",
    path: "/api/v1/indexes/markets/all",
    description: "Every tracked market and its indexes, with session and low-touch flags.",
  },
  {
    id: "markets",
    method: "GET",
    path: "/api/v1/indexes/markets/:marketCode",
    description: "One market's indexes.",
  },
  {
    id: "filings",
    method: "GET",
    path: "/api/v1/agent/disclosures",
    description:
      "Recent filings for a symbol, companyKey, or region. access and reasonCode say whether the body was readable.",
  },
];

const COLLECTIONS = [
  {
    name: "metrics",
    description:
      "One document per symbol. Computed metrics, sector and industry percentiles, valuationDCF and valuationLynch. Heatmap cells read this. A missing key means the calculator did not store a number.",
  },
  {
    name: "fundamentals",
    description:
      "EODHD fundamentals: General (sector, industry, country), Highlights, statements. Identity and profile for the deep dive.",
  },
  {
    name: "dividends",
    description: "Dividend history and yield for a symbol. Dividend-growth metrics read history.",
  },
  {
    name: "technicals",
    description:
      "Vendor technical snapshot: moving averages, 52-week high and low, beta. Not a live quote.",
  },
  {
    name: "exchange_symbols",
    description: "Symbols listed on each exchange, including large-cap membership.",
  },
  {
    name: "exchanges",
    description: "Exchange metadata used with the session clock.",
  },
  {
    name: "tracked_indexes",
    description: "Global market indexes: last close, low touches, ETF proxies.",
  },
  {
    name: "etf_catalog",
    description: "US-listed ETF identity and labels for the screener and heatmap.",
  },
  {
    name: "etf_metrics",
    description: "Raw ETF metrics such as expense ratio, yield, and returns.",
  },
  {
    name: "etf_label_percentiles",
    description: "Peer percentiles of ETFs inside a category label. The ETF heatmap reads these.",
  },
  {
    name: "market_disclosures",
    description: "Canonical filings across regions. companyKey, publishedAt, attachments.",
  },
  {
    name: "disclosure_fundamentals",
    description:
      "Figures extracted from filings for tracked companies. Empty when extraction does not apply.",
  },
  {
    name: "agent_trader_memory",
    description: "This agent's working memory: halt, policy, open positions, lessons.",
  },
  {
    name: "agent_trader_journal",
    description: "Append-only cycle, thesis, decision, and order notes. Not a price database.",
  },
];

const TOPICS = [
  { id: "goal", match: ["goal", "risk", "probability", "objective"] },
  { id: "features", match: ["feature", "guide", "interface", "overview", "what can"] },
  { id: "stocks-heatmap", match: ["stock", "heatmap", "view", "percentile", "sector"] },
  { id: "etf-heatmap", match: ["etf heatmap", "fund heatmap", "label"] },
  { id: "etf-screener", match: ["screener", "etf screen", "screen etf"] },
  { id: "markets", match: ["market", "index", "country", "session", "global"] },
  { id: "filings", match: ["filing", "disclosure", "report", "newsweb", "edgar"] },
  { id: "endpoints", match: ["endpoint", "api", "route", "http"] },
  { id: "collections", match: ["collection", "mongo", "database", "db"] },
];

function textOf(value) {
  return String(value || "").toLowerCase();
}

function topicsFor(question) {
  const q = textOf(question);
  if (!q.trim()) return ["features"];
  const hits = TOPICS.filter((topic) => topic.match.some((word) => q.includes(word))).map(
    (topic) => topic.id
  );
  return hits.length > 0 ? [...new Set(hits)] : ["features"];
}

function collectionsFor(id) {
  if (id === "filings") {
    return COLLECTIONS.filter(
      (row) => row.name.includes("disclosure") || row.name === "market_disclosures"
    );
  }
  if (id === "etf-heatmap" || id === "etf-screener") {
    return COLLECTIONS.filter((row) => row.name.startsWith("etf_"));
  }
  if (id === "markets") {
    return COLLECTIONS.filter((row) => row.name === "tracked_indexes" || row.name === "exchanges");
  }
  if (id === "stocks-heatmap") {
    return COLLECTIONS.filter((row) =>
      ["metrics", "fundamentals", "dividends", "exchange_symbols"].includes(row.name)
    );
  }
  return [];
}

function section(id) {
  if (id === "goal") return { id, goal: GOAL };
  if (id === "features") return { id, features: FEATURES };
  if (id === "endpoints") return { id, endpoints: ENDPOINTS };
  if (id === "collections") return { id, collections: COLLECTIONS };
  return {
    id,
    feature: FEATURES.find((row) => row.id === id) || null,
    endpoints: ENDPOINTS.filter((row) => row.id === id),
    collections: collectionsFor(id),
  };
}

/**
 * Answer one analyst question about what Buydy can be asked.
 * Returns only the matching sections, not the whole catalog.
 *
 * @param {{ topic?: string, question?: string }} input
 */
export function answerBuydyInterface(input = {}) {
  const question = [input.topic, input.question].filter(Boolean).join(" ");
  const topics = topicsFor(question);
  return {
    goal: GOAL,
    question: question.trim() || null,
    topics,
    sections: topics.map(section),
    next: "Use the matching tool to search. A screen with filters and no viewId is a view for this question. Do not treat a null field as evidence.",
  };
}
