export {
  ETF_US_LISTED_UNIVERSE,
  ETF_CA_LISTED_UNIVERSE,
  ETF_US_LISTED_UNIVERSE_LEGACY,
  ETF_CATALOG_SOURCE,
  US_ETF_EXCHANGE_CODE,
  ETF_CATALOG_EODHD_TYPES,
  isEtfCatalogEnabled,
} from "./constants.js";
export {
  ETF_CATALOG_EXCHANGE_CODES,
  ETF_LISTED_UNIVERSES,
  ETF_MARKETS,
  ETF_MARKET_LIST,
  etfCatalogMarketFilter,
  etfMarketForExchange,
  etfMarketForLabelId,
  etfMarketForSymbol,
  etfRowFitsMarket,
  isAgentEligibleEtfSymbol,
  parseEtfMarketParam,
  toMarketLabelIds,
  toTaxonomyLabelId,
  withTaxonomyLabels,
} from "./etfMarkets.js";
export {
  buildUsEtfSymbol,
  parseUsEtfCatalogRow,
  parseUsEtfCatalogFromSymbols,
  dropCrossListedEtfRows,
} from "./parseUsEtfRows.js";
export {
  syncEtfCatalogFromExchangeSymbols,
  loadEtfCatalogSymbols,
  loadActiveEtfCatalogEntries,
} from "./syncCatalogFromExchangeSymbols.js";
export {
  buildExchangeGeoFields,
  continentFromCountryIso2,
  deriveExchangeCity,
} from "./exchangeGeoEnrichment.js";
export { isEodhdEtfType, loadActiveEtfSymbolSet, shouldSkipStockSymbol } from "./etfExclusion.js";
/**
 * ETF label taxonomy — single source of truth for:
 * - Label definitions (ETF_LABEL_DEFINITIONS)
 * - computedLabels at sync (computeEtfLabels)
 * - Include/exclude AND filters (etfHasAllLabels / etfHasNoneOfLabels)
 * - URL param parsing (parseLabelsParam)
 * - Label-pack columns (resolveLabelsToColumns)
 * - Display names (resolveLabelDisplayNames)
 * - Mongo patches (buildComputedLabelsDocumentPatch, classifyEtfFundamentals)
 */
export {
  etfQualifiesAsMajorIndex,
  MAJOR_INDEX_PROXY_LABEL_IDS,
  matchesMajorIndexLike,
} from "./labels/etfMajorIndexLabel.js";
export {
  ETF_LABEL_DEFINITIONS,
  ETF_LABEL_QUICK_VIEWS,
  ETF_LABEL_TAXONOMY_VERSION,
  getAllEtfLabels,
  getComputedEtfLabels,
  getEtfLabelById,
  resolveEtfLabelIds,
  resolveLabelsToColumns,
  resolveLabelDisplayNames,
  buildEtfMatchContext,
  computeEtfLabels,
  evaluateMatchRule,
  labelMatchesContext,
  getLabelTaxonomy,
  getLabelTaxonomyWithCounts,
  etfHasAllLabels,
  etfHasNoneOfLabels,
  parseLabelsParam,
  parseExcludeLabelsParam,
} from "./labels/etfLabelEngine.js";
export { isBuybackEtf } from "./labels/etfLabelCatalog.js";
export {
  buildComputedLabelsDocumentPatch,
  buildCatalogLabelFlagsPatch,
  classifyEtfFundamentals,
} from "./labels/etfLabelPersistence.js";
export {
  ETF_METRICS_V1_0,
  ETF_METRIC_NULL_REASONS,
  ETF_METRIC_RANKING_DIRECTIONS,
  ETF_METRIC_SOURCES,
  ETF_METRIC_UNITS,
  ETF_METRIC_BANK_DEFINITIONS,
  getEtfMetricBankDefinition,
  getAllEtfMetricBankMetricIds,
  getCanonicalMetricIds,
  getProviderMetricIds,
  isCurrentMetricBankVersion,
} from "./metrics/etfMetricBankRegistry.js";
export { ETF_CANONICAL_METRIC_DEFINITIONS } from "./metrics/etfCanonicalMetrics.js";
export { ETF_PROVIDER_METRIC_DEFINITIONS } from "./metrics/etfProviderMetrics.js";
export {
  ETF_HEATMAP_UI_METRIC_IDS,
  ETF_HEATMAP_DEFAULT_UI_METRIC_IDS,
  ETF_HEATMAP_UI_TO_BANK_METRIC_ID,
  ETF_HEATMAP_UI_LEGACY_ALIASES,
  ETF_HEATMAP_DEFAULT_LABEL_IDS,
  resolveHeatmapBankMetricId,
  resolveHeatmapUiMetricId,
  getEtfHeatmapBankMetricIds,
  normalizeHeatmapMetricIds,
  normalizeHeatmapMetricId,
  resolveHeatmapRegistryFieldId,
} from "./metrics/etfHeatmapMetrics.js";
export { parseHeatmapLabelIdsParam, parseEtfHeatmapParams } from "./metrics/etfHeatmapParams.js";
export {
  ETF_HEATMAP_BACKGROUND_BATCH_SIZE,
  buildEtfHeatmapLabelLoadPlan,
} from "./metrics/etfHeatmapLabelLoadPlan.js";
export {
  groupFundamentalsByLabel,
  indexRawMetricsBySymbol,
  indexPercentilesByLabelSymbol,
  indexAggregatesByLabelMetric,
  buildEtfHeatmapGroups,
  summarizeEtfHeatmapGroups,
} from "./metrics/etfHeatmapGroupAssembly.js";
export {
  ETF_PERCENTILES_V1_0,
  ETF_LABEL_MIN_ETF_COUNT,
  ETF_PERCENTILE_MIN_PEERS,
  ETF_PERCENTILE_UI_MIN_SAMPLE,
  getEtfHeatmapPercentileMetricIds,
} from "./metrics/etfPercentileRules.js";
export {
  calculateMidRankPercentile,
  averageRaw,
  calculateAbsoluteRank,
  computeLabelMetricPercentiles,
} from "./metrics/midRankPercentile.js";
export {
  ETF_LABEL_MEDIAN_MIN_COUNT,
  ETF_OPPORTUNITY_SCORE_METRIC_ID,
  ETF_LIQUID_ELIGIBLE_METRIC_ID,
  ETF_ADV_METRIC_ID,
  ETF_SPREAD_METRIC_ID,
  ETF_LIQUID_MIN_ADV,
  ETF_OPPORTUNITY_MIN_INPUTS,
  ETF_LABEL_MEDIAN_METRIC_IDS,
  ETF_OPPORTUNITY_COMPONENTS,
  ETF_DUEL_FIELDS,
  labelMedian,
  orientedLabelPct,
  etfOpportunityScore,
  scoreSymbolInLabel,
  etfDuelVector,
  etfLiquidEligible,
} from "./metrics/etfOpportunityScore.js";
export {
  buildEtfApplicabilityContext,
  isMetricApplicable,
  isBondLikeEtf,
  isEquityLikeEtf,
} from "./metrics/etfMetricApplicability.js";
export {
  normalizeEodhdNumericValue,
  parseEodhdNumber,
  isEodhdMissingString,
} from "./metrics/normalizeEodhdValue.js";
export {
  TRADING_DAYS_PER_YEAR,
  HISTORY_MIN_TRADING_DAYS,
  buildDailyReturns,
  totalReturnOverTradingDays,
  annualizeCumulativeReturn,
  annualizedVolatility,
  downsideDeviationAnnualized,
  sharpeRatioAnnualized,
  sortinoRatioAnnualized,
  maximumDrawdown,
  alignDailyReturns,
  regressionBetaAlpha,
  trackingErrorAnnualized,
  trackingDifferenceOverWindow,
  hasMinTradingDays,
  calendarYearsBetween,
  calculateAverageDailyDollarVolume,
} from "./metrics/etfReturnMath.js";
export {
  isUsableMetricValue,
  valuesEqualWithinTolerance,
  bothNullOrBothNumeric,
  nullReasonsEqual,
  nullReasonInSet,
} from "./metrics/etfMetricCompare.js";
export {
  ETF_BENCHMARK_RELATIVE_METRIC_IDS,
  ETF_BENCHMARK_RETURN_SERIES_METRIC_IDS,
  ETF_METRIC_DUPLICATE_PAIRS,
  ETF_METRIC_DEPENDENCY_RULES,
  ETF_BENCHMARK_NULL_REASON_GROUPS,
  ETF_METRIC_VERIFICATION_RULE_KINDS,
  ETF_METRIC_VERIFICATION_MANIFEST,
} from "./metrics/etfMetricVerificationRules.js";
export {
  buildMetricSnapshot,
  getSnapshotEntry,
  verifyMetricSnapshot,
  verifyMetricResults,
  summarizeVerificationViolations,
  nullReasonsEquivalent,
} from "./metrics/etfMetricVerification.js";
