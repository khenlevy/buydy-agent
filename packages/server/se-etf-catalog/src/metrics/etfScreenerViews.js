import {
  ETF_COUNTRY_MARKETS,
  etfCountryViewExcludeLabels,
  etfScreenerCountryViewId,
} from "./etfCountryMarkets.js";

/** Stable id — not a Mongo ObjectId. */
export const ETF_SYSTEM_TOP_LOSERS_VIEW_ID = "__system:etf-top-losers__";

/** Stable id — not a Mongo ObjectId. */
export const ETF_SYSTEM_GEO_LOSERS_VIEW_ID = "__system:etf-geo-losers__";

/** Stable id — not a Mongo ObjectId. */
export const ETF_SYSTEM_TOP_BOND_DIV_VIEW_ID = "__system:etf-top-bond-div__";

/** Stable id — not a Mongo ObjectId. */
export const ETF_SYSTEM_METALS_VIEW_ID = "__system:etf-screener-metals__";

/** Stable id — not a Mongo ObjectId. */
export const ETF_SYSTEM_EARTH_VIEW_ID = "__system:etf-screener-earth__";

/** Stable id — not a Mongo ObjectId. */
export const ETF_SYSTEM_SEMICONDUCTORS_VIEW_ID = "__system:etf-screener-semiconductors__";

/** Stable id — not a Mongo ObjectId. */
export const ETF_SYSTEM_PE_DIV_LOW_VIEW_ID = "__system:etf-pe-div-low__";

/**
 * @deprecated Abs Price merged into Top Losers — kept for URL/view-id migration.
 */
export const ETF_SYSTEM_ABS_PRICE_VIEW_ID = "__system:etf-abs-price__";

/** @deprecated Use ETF_SYSTEM_TOP_LOSERS_VIEW_ID */
export const ETF_SYSTEM_DEFAULT_VIEW_ID = ETF_SYSTEM_TOP_LOSERS_VIEW_ID;

const GEO_LOSER_FILTERS = Object.freeze([{ field: "marketCap", op: "gte", value: 500_000_000 }]);

const TOP_LOSERS_FILTERS = Object.freeze([{ field: "marketCap", op: "gte", value: 500_000_000 }]);

const SHARED_LOSER_EXCLUDES = Object.freeze([
  "leveraged",
  "crypto",
  "bitcoin",
  "options-based",
  "bonds",
]);

const GEO_LOSER_SORTS = Object.freeze([
  { field: "DrawdownFrom52WHigh", order: "asc" },
  { field: "PriceChange6M", order: "asc" },
  { field: "PriceChange1Y", order: "asc" },
  { field: "dividendYield", order: "desc" },
  { field: "marketCap", order: "desc" },
]);

const TOP_LOSERS_SORTS = Object.freeze([
  { field: "DistanceFrom1YLow", order: "asc" },
  { field: "DistanceFrom9MLow", order: "asc" },
  { field: "DistanceFrom6MLow", order: "asc" },
  { field: "DistanceFrom3MLow", order: "asc" },
  { field: "DistanceFrom1MLow", order: "asc" },
  { field: "DistanceFrom1WLow", order: "asc" },
  { field: "marketCap", order: "desc" },
]);

const TOP_LOSERS_STATIC_COLUMNS = Object.freeze(["symbol", "name", "etfCategory", "marketCap"]);

const TOP_LOSERS_COLUMNS = Object.freeze([
  "DistanceFrom1YLow",
  "PriceChange1Y",
  "DistanceFrom9MLow",
  "PriceChange9M",
  "DistanceFrom6MLow",
  "PriceChange6M",
  "DistanceFrom3MLow",
  "PriceChange3M",
  "DistanceFrom1MLow",
  "PriceChange1M",
  "DistanceFrom1WLow",
  "PriceChange1W",
  "DrawdownFrom52WHigh",
  "dividendYield",
]);

const TOP_BOND_DIV_EXCLUDES = Object.freeze(["leveraged"]);

const THEME_LOSER_COLUMNS = Object.freeze([
  "DistanceFrom1YLow",
  "PriceChange1Y",
  "DistanceFrom9MLow",
  "PriceChange9M",
  "peRatio",
  "dividendYield",
]);

const THEME_LOSER_SORTS = Object.freeze([
  { field: "DistanceFrom1YLow", order: "asc" },
  { field: "dividendYield", order: "asc" },
]);

/** Country books stay broader than Top Losers ($500M). */
const COUNTRY_AUM_FILTER = Object.freeze([{ field: "marketCap", op: "gte", value: 10_000_000 }]);

/** Same idea as the stock country columns: 1Y low, valuation, then the longer window. */
const COUNTRY_SCREENER_COLUMNS = Object.freeze([
  "DistanceFrom1YLow",
  "PriceChange1Y",
  "peRatio",
  "DistanceFrom6MLow",
  "PriceChange6M",
  "DrawdownFrom52WHigh",
  "dividendYield",
  "etfExpenseRatio",
]);

const COUNTRY_SCREENER_SORTS = Object.freeze([
  { field: "DistanceFrom1YLow", order: "asc" },
  { field: "peRatio", order: "asc" },
  { field: "PriceChange1Y", order: "asc" },
  { field: "dividendYield", order: "desc" },
]);

function buildScreenerCountryView(market) {
  return Object.freeze({
    name: market.name,
    countryIso: market.iso,
    staticColumns: TOP_LOSERS_STATIC_COLUMNS,
    columns: COUNTRY_SCREENER_COLUMNS,
    labels: Object.freeze([market.labelId]),
    excludeLabels: Object.freeze(etfCountryViewExcludeLabels(market)),
    filters: COUNTRY_AUM_FILTER,
    sorts: COUNTRY_SCREENER_SORTS,
  });
}

const SCREENER_COUNTRY_VIEWS = Object.freeze(
  Object.fromEntries(
    ETF_COUNTRY_MARKETS.map((market) => [
      etfScreenerCountryViewId(market.name),
      buildScreenerCountryView(market),
    ])
  )
);

export const ETF_SCREENER_COUNTRY_VIEW_IDS = Object.freeze(Object.keys(SCREENER_COUNTRY_VIEWS));

export function isEtfScreenerCountryViewId(viewId) {
  return ETF_SCREENER_COUNTRY_VIEW_IDS.includes(viewId);
}

/** Canonical virtual ETF screener views (not stored per user). */
export const ETF_SYSTEM_VIEWS_RAW = Object.freeze({
  [ETF_SYSTEM_TOP_LOSERS_VIEW_ID]: Object.freeze({
    name: "Top Losers",
    staticColumns: TOP_LOSERS_STATIC_COLUMNS,
    columns: TOP_LOSERS_COLUMNS,
    labels: [],
    excludeLabels: SHARED_LOSER_EXCLUDES,
    filters: TOP_LOSERS_FILTERS,
    sorts: TOP_LOSERS_SORTS,
  }),
  [ETF_SYSTEM_TOP_BOND_DIV_VIEW_ID]: Object.freeze({
    name: "Top Bond Div",
    staticColumns: TOP_LOSERS_STATIC_COLUMNS,
    columns: TOP_LOSERS_COLUMNS,
    labels: ["bonds"],
    excludeLabels: TOP_BOND_DIV_EXCLUDES,
    filters: TOP_LOSERS_FILTERS,
    sorts: TOP_LOSERS_SORTS,
  }),
  [ETF_SYSTEM_GEO_LOSERS_VIEW_ID]: Object.freeze({
    name: "Geo Losers",
    columns: [
      "exchangeContinent",
      "exchangeCountry",
      "exchangeCity",
      "PriceChange6M",
      "PriceChange9M",
      "PriceChange1Y",
    ],
    labels: ["major-index"],
    excludeLabels: SHARED_LOSER_EXCLUDES,
    filters: GEO_LOSER_FILTERS,
    sorts: GEO_LOSER_SORTS,
  }),
  [ETF_SYSTEM_METALS_VIEW_ID]: Object.freeze({
    name: "Metals",
    columns: THEME_LOSER_COLUMNS,
    labels: ["rare-metals"],
    excludeLabels: SHARED_LOSER_EXCLUDES,
    filters: TOP_LOSERS_FILTERS,
    sorts: THEME_LOSER_SORTS,
  }),
  [ETF_SYSTEM_EARTH_VIEW_ID]: Object.freeze({
    name: "Earth",
    columns: THEME_LOSER_COLUMNS,
    labels: ["rare-earth"],
    excludeLabels: SHARED_LOSER_EXCLUDES,
    filters: TOP_LOSERS_FILTERS,
    sorts: THEME_LOSER_SORTS,
  }),
  [ETF_SYSTEM_SEMICONDUCTORS_VIEW_ID]: Object.freeze({
    name: "Semiconductors",
    columns: THEME_LOSER_COLUMNS,
    labels: ["semiconductors"],
    excludeLabels: SHARED_LOSER_EXCLUDES,
    filters: TOP_LOSERS_FILTERS,
    sorts: THEME_LOSER_SORTS,
  }),
  [ETF_SYSTEM_PE_DIV_LOW_VIEW_ID]: Object.freeze({
    name: "P/E DIV LOW",
    columns: THEME_LOSER_COLUMNS,
    labels: [],
    excludeLabels: SHARED_LOSER_EXCLUDES,
    filters: TOP_LOSERS_FILTERS,
    sorts: THEME_LOSER_SORTS,
  }),
  ...SCREENER_COUNTRY_VIEWS,
});

export const ETF_SYSTEM_VIEW_IDS = Object.freeze(Object.keys(ETF_SYSTEM_VIEWS_RAW));

/** @deprecated Use ETF_SYSTEM_VIEWS_RAW[ETF_SYSTEM_TOP_LOSERS_VIEW_ID] */
export const ETF_SYSTEM_DEFAULT_VIEW_RAW = ETF_SYSTEM_VIEWS_RAW[ETF_SYSTEM_TOP_LOSERS_VIEW_ID];

export function isSystemEtfViewId(viewId) {
  return ETF_SYSTEM_VIEW_IDS.includes(viewId) || viewId === ETF_SYSTEM_ABS_PRICE_VIEW_ID;
}

export function isDefaultSystemEtfViewId(viewId) {
  return viewId === ETF_SYSTEM_TOP_LOSERS_VIEW_ID || viewId === ETF_SYSTEM_ABS_PRICE_VIEW_ID;
}

export function normalizeSystemEtfViewId(viewId) {
  if (viewId === ETF_SYSTEM_ABS_PRICE_VIEW_ID) {
    return ETF_SYSTEM_TOP_LOSERS_VIEW_ID;
  }
  return viewId;
}

function normalizeSortOrder(order) {
  return order === "asc" ? "asc" : "desc";
}

function normalizeSorts(rawSorts) {
  if (!Array.isArray(rawSorts)) return [];
  return rawSorts.map((spec) => ({
    field: spec.field,
    order: normalizeSortOrder(spec.order),
  }));
}

/** Public screener view shape for API and web clients. */
export function buildEtfScreenerSystemViewPublic(viewId) {
  const normalizedId = normalizeSystemEtfViewId(viewId);
  const raw = ETF_SYSTEM_VIEWS_RAW[normalizedId];
  if (!raw) {
    throw new Error(`Unknown system ETF screener view: ${viewId}`);
  }

  const sorts = normalizeSorts(raw.sorts);
  const firstSort = sorts[0];

  return {
    id: normalizedId,
    isSystem: true,
    isDefault: isDefaultSystemEtfViewId(normalizedId),
    screen: "screener",
    name: raw.name,
    countryIso: raw.countryIso ?? null,
    staticColumns: Array.isArray(raw.staticColumns) ? [...raw.staticColumns] : undefined,
    columns: [...(raw.columns ?? [])],
    labels: [...(raw.labels ?? [])],
    excludeLabels: [...(raw.excludeLabels ?? [])],
    filters: [...(raw.filters ?? [])],
    sorts,
    sort: firstSort?.field ?? null,
    order: firstSort?.order ?? null,
    createdAt: null,
    updatedAt: null,
  };
}
