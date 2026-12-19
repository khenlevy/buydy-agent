import {
  ETF_COUNTRY_MARKETS,
  etfCountryViewExcludeLabels,
  etfHeatmapCountryViewId,
} from "./etfCountryMarkets.js";

/** Shared protected-view configuration for ETF heatmap clients and API. */
export const ETF_HEATMAP_SYSTEM_DEFAULT_VIEW_ID = "__system:etf-heatmap-overview__";
export const ETF_HEATMAP_SYSTEM_BONDS_VIEW_ID = "__system:etf-heatmap-bonds__";
export const ETF_HEATMAP_SYSTEM_HOUSING_VIEW_ID = "__system:etf-heatmap-housing__";
export const ETF_HEATMAP_SYSTEM_CRYPTO_VIEW_ID = "__system:etf-heatmap-crypto__";
export const ETF_HEATMAP_SYSTEM_EARTH_VIEW_ID = "__system:etf-heatmap-earth__";
export const ETF_HEATMAP_SYSTEM_METALS_VIEW_ID = "__system:etf-heatmap-metals__";
export const ETF_HEATMAP_SYSTEM_SEMICONDUCTORS_VIEW_ID = "__system:etf-heatmap-semiconductors__";
export const ETF_HEATMAP_SYSTEM_CLO_VIEW_ID = "__system:etf-heatmap-clo__";
export const ETF_HEATMAP_SYSTEM_UTILITIES_VIEW_ID = "__system:etf-heatmap-utilities__";
export const ETF_HEATMAP_SYSTEM_AGENT_BUYBACK_VIEW_ID = "__system:etf-heatmap-agent-etf-buyback__";

const AUM_FLOOR_FILTER = Object.freeze([{ field: "marketCap", op: "gte", value: 10_000_000 }]);

const SHARED_NOISE_EXCLUDES = Object.freeze(["leveraged", "bonds"]);

const INCOME_STYLE_EXCLUDES = Object.freeze([
  ...SHARED_NOISE_EXCLUDES,
  "government",
  "em-bonds",
  "global-bond",
  "bitcoin",
  "crypto",
]);

const THEME_LABEL_EXCLUDES = Object.freeze(["leveraged", "government", "em-bonds", "global-bond"]);

export const ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS = Object.freeze([
  "marketCap",
  "DistanceFrom1YLow",
  "etfExpenseRatio",
  "dividendYield",
]);

export const ETF_HEATMAP_SYSTEM_DEFAULT_SORTS = Object.freeze([
  { field: "DistanceFrom1YLow", order: "desc" },
  { field: "dividendYield", order: "desc" },
  { field: "etfExpenseRatio", order: "desc" },
]);

const HOUSING_COLUMNS = Object.freeze([
  "marketCap",
  "DistanceFrom1YLow",
  "dividendYield",
  "etfExpenseRatio",
]);

const HOUSING_SORTS = Object.freeze([
  { field: "DistanceFrom1YLow", order: "desc" },
  { field: "marketCap", order: "desc" },
  { field: "etfExpenseRatio", order: "asc" },
]);

const CRYPTO_COLUMNS = Object.freeze([
  "marketCap",
  "PriceChange1Y",
  "DistanceFrom1YLow",
  "etfExpenseRatio",
]);

const CRYPTO_SORTS = Object.freeze([
  { field: "marketCap", order: "desc" },
  { field: "PriceChange1Y", order: "desc" },
  { field: "etfExpenseRatio", order: "asc" },
]);

/** Percentile sort: desc on a lower-is-better min gap puts names at the low first. */
const COUNTRY_HEATMAP_COLUMNS = Object.freeze([
  "marketCap",
  "DistanceFrom1YLow",
  "PriceChange1Y",
  "DistanceFrom6MLow",
  "DrawdownFrom52WHigh",
  "dividendYield",
]);

const COUNTRY_HEATMAP_SORTS = Object.freeze([
  { field: "DistanceFrom1YLow", order: "desc" },
  { field: "PriceChange1Y", order: "asc" },
  { field: "dividendYield", order: "desc" },
]);

const COUNTRY_AUM_FILTER = Object.freeze([{ field: "marketCap", op: "gte", value: 10_000_000 }]);

function buildHeatmapCountryView(market) {
  return Object.freeze({
    name: market.name,
    countryIso: market.iso,
    columns: COUNTRY_HEATMAP_COLUMNS,
    labels: Object.freeze([market.labelId]),
    excludeLabels: Object.freeze(etfCountryViewExcludeLabels(market)),
    filters: COUNTRY_AUM_FILTER,
    sorts: COUNTRY_HEATMAP_SORTS,
    hideIncompleteRows: false,
  });
}

const HEATMAP_COUNTRY_VIEWS = Object.freeze(
  Object.fromEntries(
    ETF_COUNTRY_MARKETS.map((market) => [
      etfHeatmapCountryViewId(market.name),
      buildHeatmapCountryView(market),
    ])
  )
);

export const ETF_HEATMAP_COUNTRY_VIEW_IDS = Object.freeze(Object.keys(HEATMAP_COUNTRY_VIEWS));

export function isEtfHeatmapCountryViewId(viewId) {
  return ETF_HEATMAP_COUNTRY_VIEW_IDS.includes(viewId);
}

export const ETF_HEATMAP_SYSTEM_VIEWS_RAW = Object.freeze({
  [ETF_HEATMAP_SYSTEM_DEFAULT_VIEW_ID]: Object.freeze({
    name: "Income",
    columns: ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    labels: Object.freeze(["dividend"]),
    excludeLabels: INCOME_STYLE_EXCLUDES,
    filters: AUM_FLOOR_FILTER,
    sorts: ETF_HEATMAP_SYSTEM_DEFAULT_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_BONDS_VIEW_ID]: Object.freeze({
    name: "Bonds",
    columns: ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    labels: Object.freeze(["bonds"]),
    excludeLabels: Object.freeze([
      "leveraged",
      "government",
      "em-bonds",
      "global-bond",
      "bitcoin",
      "crypto",
    ]),
    filters: AUM_FLOOR_FILTER,
    sorts: ETF_HEATMAP_SYSTEM_DEFAULT_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_HOUSING_VIEW_ID]: Object.freeze({
    name: "Housing",
    columns: HOUSING_COLUMNS,
    labels: Object.freeze(["homebuilders"]),
    excludeLabels: Object.freeze([...SHARED_NOISE_EXCLUDES, "crypto", "bitcoin"]),
    filters: AUM_FLOOR_FILTER,
    sorts: HOUSING_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_CRYPTO_VIEW_ID]: Object.freeze({
    name: "Crypto",
    columns: CRYPTO_COLUMNS,
    labels: Object.freeze(["crypto"]),
    excludeLabels: Object.freeze([...SHARED_NOISE_EXCLUDES]),
    filters: AUM_FLOOR_FILTER,
    sorts: CRYPTO_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_EARTH_VIEW_ID]: Object.freeze({
    name: "Earth",
    columns: ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    labels: Object.freeze(["rare-earth"]),
    excludeLabels: THEME_LABEL_EXCLUDES,
    filters: Object.freeze([]),
    sorts: ETF_HEATMAP_SYSTEM_DEFAULT_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_METALS_VIEW_ID]: Object.freeze({
    name: "Metals",
    columns: ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    labels: Object.freeze(["rare-metals"]),
    excludeLabels: THEME_LABEL_EXCLUDES,
    filters: Object.freeze([]),
    sorts: ETF_HEATMAP_SYSTEM_DEFAULT_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_SEMICONDUCTORS_VIEW_ID]: Object.freeze({
    name: "Semiconductors",
    columns: ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    labels: Object.freeze(["semiconductors"]),
    excludeLabels: THEME_LABEL_EXCLUDES,
    filters: Object.freeze([]),
    sorts: ETF_HEATMAP_SYSTEM_DEFAULT_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_CLO_VIEW_ID]: Object.freeze({
    name: "CLO",
    columns: ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    labels: Object.freeze(["clo"]),
    excludeLabels: Object.freeze([]),
    filters: Object.freeze([]),
    sorts: Object.freeze([
      { field: "marketCap", order: "desc" },
      { field: "dividendYield", order: "desc" },
      { field: "etfExpenseRatio", order: "asc" },
    ]),
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_UTILITIES_VIEW_ID]: Object.freeze({
    name: "Utilities",
    columns: ETF_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
    labels: Object.freeze(["utilities"]),
    excludeLabels: THEME_LABEL_EXCLUDES,
    filters: AUM_FLOOR_FILTER,
    sorts: ETF_HEATMAP_SYSTEM_DEFAULT_SORTS,
    hideIncompleteRows: true,
  }),
  [ETF_HEATMAP_SYSTEM_AGENT_BUYBACK_VIEW_ID]: Object.freeze({
    name: "Agent ETF buyback",
    columns: Object.freeze(["marketCap", "DistanceFrom1YLow", "PriceChange1W", "dividendYield"]),
    labels: Object.freeze(["buyback"]),
    excludeLabels: Object.freeze(["leveraged"]),
    filters: Object.freeze([]),
    sorts: Object.freeze([{ field: "EtfOpportunityScore", order: "desc" }]),
    hideIncompleteRows: false,
  }),
  ...HEATMAP_COUNTRY_VIEWS,
});

export const ETF_HEATMAP_SYSTEM_VIEW_IDS = Object.freeze(Object.keys(ETF_HEATMAP_SYSTEM_VIEWS_RAW));

export function isSystemEtfHeatmapViewId(viewId) {
  return ETF_HEATMAP_SYSTEM_VIEW_IDS.includes(viewId);
}

export function isDefaultSystemEtfHeatmapViewId(viewId) {
  return viewId === ETF_HEATMAP_SYSTEM_DEFAULT_VIEW_ID;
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

/** Public heatmap view shape for API and web clients. */
export function buildEtfHeatmapSystemViewPublic(viewId) {
  const raw = ETF_HEATMAP_SYSTEM_VIEWS_RAW[viewId];
  if (!raw) {
    throw new Error(`Unknown system ETF heatmap view: ${viewId}`);
  }

  const sorts = normalizeSorts(raw.sorts);
  const firstSort = sorts[0];

  return {
    id: viewId,
    isSystem: true,
    isDefault: isDefaultSystemEtfHeatmapViewId(viewId),
    screen: "heatmap",
    name: raw.name,
    countryIso: raw.countryIso ?? null,
    columns: [...(raw.columns ?? [])],
    labels: [...(raw.labels ?? [])],
    excludeLabels: [...(raw.excludeLabels ?? [])],
    filters: [...(raw.filters ?? [])],
    sorts,
    sort: firstSort?.field ?? null,
    order: firstSort?.order ?? null,
    hideIncompleteRows: raw.hideIncompleteRows !== false,
    createdAt: null,
    updatedAt: null,
  };
}
