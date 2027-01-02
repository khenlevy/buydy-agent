export * from './jobs.js';
export * from './endpoints.js';
export * from './metrics.js';
export * from './appSeoRoutes.js';

export {
  AGENT_MIN_DCF_UPSIDE,
  buildStockOpportunity,
  buildEtfOpportunity,
  foldEtfLabelRows,
} from './agentOpportunity.js';

export {
  FUNDAMENTALS_EPS_HIGHLIGHT_KEYS,
  FUNDAMENTALS_EPS_INCOME_KEYS,
  hasPositiveEpsInFundamentals,
  hasPositiveEpsInHighlights,
  hasPositiveEpsInQuarterlyIncome,
  hasQuarterlyIncomeStatement,
} from './fundamentalsEpsProbe.js';

export {
  DIVIDEND_YIELD_METRIC_IDS,
  DIVIDEND_GROWTH_METRIC_IDS,
  isDividendYieldMetricId,
  isDividendGrowthMetricId,
} from './dividendMetricIds.js';

export {
  DEBT_TO_EQUITY_NEGATIVE_EQUITY,
  DEBT_TO_EQUITY_CHANGE_NEGATIVE_EQUITY,
  isNegativeEquityDebtToEquity,
  isNegativeEquityDebtToEquityChange,
} from './debtToEquity.js';
export { SIGNED_CHANGE_PERCENT_LIMIT } from './signedChangeBounds.js';

export {
  PERFORMANCE_PRICE_CHANGE_METRIC_IDS,
  PRICE_TO_EARNINGS_METRIC_IDS,
  PRICE_TO_EARNINGS_CHANGE_METRIC_IDS,
  STOCK_PERFORMANCE_1Y_METRIC_IDS,
  PRICE_CHANGE_1Y_METRIC_ID,
  PRICE_TO_EARNINGS_CHANGE_1Y_METRIC_ID,
  PERFORMANCE_PRICE_CHANGE_METRIC_ID_SET,
  PRICE_TO_EARNINGS_METRIC_ID_SET,
  isPerformancePriceChangeMetricId,
  isPriceToEarningsMetricId,
  isPriceToEarningsFamilyMetricId,
} from './priceMetricIds.js';

export {
  RETURN_HORIZONS,
  RETURN_LOOKBACK_BUFFER,
  PRICE_LEVEL_WINDOWS,
  MOVING_AVERAGE_SESSIONS,
  requiredTradingDays,
} from './returnHorizons.js';

export {
  STOCK_PERIOD_LOW_GAP_METRIC_IDS,
  STOCK_PERIOD_LOW_GAP_METRIC_ID_SET,
  isStockPeriodLowGapMetricId,
} from './periodLowMetricIds.js';

export {
  resolveHeatmapApiCompleteMetrics,
  resolveStockHeatmapCompleteMetrics,
} from './heatmapCompleteMetrics.js';
export {
  HEATMAP_MAX_PAGE_LIMIT,
  fetchHeatmapCursorPages,
} from './heatmapPaging.js';

export { overlayViewLocalPercentiles } from './viewLocalPercentiles.js';
export {
  averageRaw,
  calculateAbsoluteRank,
  calculateMidRankPercentile,
  computeLabelMetricPercentiles,
} from './midRankPercentile.js';

export {
  getCalculableMetrics,
  getDefaultMetricsForAPI,
  getMetricsConfigForJobs,
  validateMetrics,
  getMetricDisplayInfo,
  getCalculatorMapping,
  logMetricsConfiguration,
  normalizeCurrencyCode,
  quoteMinorUnitScale,
  majorCurrencyForQuote,
  minorQuoteCurrencyOf,
  STATEMENT_CURRENCY_MIXED,
  HEATMAP_PRICE_CHANGE_METRIC_KEYS,
  isHeatmapContextOnlyMetric,
  isHeatmapMetricLongerThanOneYear,
  getHeatmapEmailRankingMetrics,
  passesHeatmapDeclinerPriceFilter,
} from './metricsUtils.js';

export {
  DCF_EXCLUDED_FINANCIAL_INDUSTRIES,
  DCF_NOT_APPLICABLE_FINANCIAL,
  isDcfExcludedFinancial,
  DEBT_NOT_REPORTED,
  INDUSTRY_UNKNOWN,
  issuerIndustry,
} from './financialIssuers.js';

export {
  COMPOSITE_GROUPS,
  COMPOSITE_MIN_INDUSTRY_PEERS,
  COMPOSITE_RANK_LEVEL,
  FINANCIAL_COMPOSITE_GROUPS,
  compositeRankPaths,
  computeCompositeScore,
  scoreCompositeGroup,
} from './compositeScore.js';

export {
  SIGN_ID_TO_METRIC_PATH,
  SNAPSHOT_RANKED_PATHS,
  SNAPSHOT_UNIVERSE_PATHS,
  SNAPSHOT_VALUE_ONLY_PATHS,
  metricPathOfSignId,
} from './metricsSnapshotIds.js';

export {
  PICK_SCORE_MIN_ADV_USD,
  PICK_SCORE_MIN_COVERAGE,
  PICK_SCORE_SIGNALS,
  PICK_SCORE_VERSION,
  computePickScore,
  pickScoreRankPaths,
  weightedRankScore,
} from './pickScore.js';

export {
  TRACKED_SCORE_IDS,
  SCORE_TOP_SIZE,
  SCORE_TRACK_HORIZONS,
  SCORE_MAX_CLOSE_AGE_DAYS,
  SCORE_MIN_MEASURED_PICKS,
  SCORE_BACKTEST_6M,
  SCORE_RECENT_RECORDS,
  assessScoreTrack,
  dateDaysBefore,
  daysBetween,
  separateOutcomes,
} from './scoreTracking.js';

export {
  PERCENTILE_INVERT_CATEGORIES,
  MIXED_DIRECTION_RANK_IDS,
  shouldInvertPercentileCategory,
  transformPercentileForRanking,
  invertPercentileWhenLowerIsBetter,
} from './percentileTransform.js';

export {
  calculateWeightedRank,
  calculateGeometricMeanRank,
  extractFlatMetricPercentiles,
  extractFlatMetricRawValues,
  hasAllMetricPercentiles,
} from './rankingScore.js';

export {
  DEFAULT_PERCENTILE_MIN_SAMPLE_SIZE,
  DEFAULT_PERCENTILE_MIN_UNIQUE_VALUES,
  SPARSE_PERCENTILE_MIN_SAMPLE_SIZE,
  SPARSE_PERCENTILE_MIN_UNIQUE_VALUES,
  PE_SKIP_SECTORS,
  isPriceToEarningsFamilyMetric,
  isDividendGrowthMetric,
  getPercentileMinSampleSize,
  getPercentileMinUniqueValues,
  shouldSkipPercentileMetricForGroup,
  shouldCapPercentileOutliers,
  getPercentileRuleMetadata,
} from './percentileRules.js';

export {
  calculatePercentileRank,
  computePercentiles,
  assignPercentiles,
  computePercentilesForGroup,
  isEligibleForValuationPercentile,
} from './peerPercentileMath.js';

export { JOB_CONFIG, getMaxAgeCutoff, getJobConfig } from './jobConfig.js';

export { getStocksCycleWorkflow } from './cycleWorkflow.js';
export {
  CYCLE_PAUSE_KIND,
  CYCLE_PAUSE_REASON,
  isEodhdCreditPauseReason,
  resolveCyclePauseKind,
} from './cyclePause.js';
export {
  CYCLE_CONTROL_ACTION,
  CYCLE_CONTROL_POLL_MS,
  isCycleControlAction,
} from './cycleControl.js';
export {
  EODHD_CALL_PRIORITY,
  getEodhdCallLanes,
  findInvalidEodhdCallDeclarations,
} from './eodhdCallPlan.js';

export {
  normalizeListingType,
  isCommonStock,
  isIndexSymbol,
} from './listingTypes.js';

export {
  computeRunDurationMs,
  coerceDate,
  isValidRunForDailyChart,
  utcDayKeyFromDate,
  utcDayKeyFromEndedAt,
  buildJobsSummaryStats,
  reduceStatusCountRows,
  mapAnalyticsRunRow,
  groupRunsByUtcDay,
  buildDailyAnalytics,
  findCycleGroupBoundaries,
  sortRunsForDay,
  countDistinctCycles,
  buildJobColorMap,
  getJobColor,
  getJobColorLegend,
  formatDurationMs,
  formatDayLabel,
  buildUtcDayRangeKeys,
  buildPerRunRangeBarSeries,
  buildDailyTotalsSeries,
} from './jobAnalytics/index.js';

export {
  CYCLE_JOB_OUTCOME,
  EMPTY_LARGE_CAP_MESSAGE,
  buildEmptyLargeCapResult,
  buildEmptyPercentileResult,
  isEmptyLargeCapResult,
  isEmptyPercentileResult,
  isDegradedCycleJobResult,
  cycleJobNeedsRerun,
  deriveCycleJobStatus,
  normalizeCycleJobResult,
  getActiveCycleWorkflowJobs,
  isCycleWorkflowComplete,
} from './cycleJobResult.js';

export {
  INDEX_THRESHOLD_WINDOWS,
  INDEX_THRESHOLD_KEYS,
  INDEX_THRESHOLD_MONTHS,
  INDEX_THRESHOLD_LABELS,
  INDEX_THRESHOLD_COLORS,
  INDEX_THRESHOLD_TOUCH_TOLERANCE,
  createEmptyIndexThresholds,
  getIndexThresholdWindow,
  INDEX_LOW_DISPLAY_LABELS,
  formatIndexLowHorizonLabel,
  formatIndexLowSummary,
  resolveIndexLowSummary,
} from './indexThresholds.js';

export {
  getIndexEtfProxies,
  getIndexEtfProxiesMap,
  getIndexQuoteMetadata,
  getIndexQuotesMetadataMap,
  buildEtfYahooQuoteUrl,
  resolveTrackedIndexYahooQuote,
} from './indexEtfProxies.js';

export { symbolToYahoo } from './symbolEodhdToYahoo.js';

export {
  HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD,
  HEATMAP_PRICE_RANGE_WHOLE_RANGE,
  getActivePriceFilterPeriods,
  isWholeRangePriceFilter,
  buildEffectivePriceRangeFilters,
  normalizePriceRangeFilters,
} from './heatmapPriceFilters.js';

export {
  MARKET_SESSION_OPEN,
  MARKET_SESSION_CLOSED,
  DEFAULT_MARKET_SESSION_FILTER,
  normalizeMarketSessionFilter,
  isMarketSessionFilterActive,
  toggleMarketSessionFilter,
} from './marketSessionFilter.js';

export {
  STOCK_HEATMAP_DEFAULT_VISIBLE_COLUMNS,
  STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS,
  STOCK_HEATMAP_DEFAULT_FETCH_METRICS,
  STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS,
  STOCK_HEATMAP_TOP_TRIAGE_6M_WEIGHTS,
  STOCK_HEATMAP_TOP_TRIAGE_6M_CONTEXT_ONLY,
  STOCK_HEATMAP_TOP_TRIAGE_6M_COMPLETE,
  STOCK_HEATMAP_TOP_TRIAGE_6M_SCORED,
  STOCK_HEATMAP_DEFIANT_LOSERS_COLUMNS,
  STOCK_HEATMAP_GROWTH_CORE_COLUMNS,
  STOCK_HEATMAP_EX_US_GROWTH_COLUMNS,
  STOCK_HEATMAP_EX_US_STAPLES_COLUMNS,
  STOCK_HEATMAP_ALLIED_CASH_GROWTH_COLUMNS,
  STOCK_HEATMAP_EX_US_REAL_ESTATE_COLUMNS,
  STOCK_HEATMAP_EX_US_YIELD_LEVERAGE_COLUMNS,
  STOCK_HEATMAP_EX_US_BANKS_COLUMNS,
  STOCK_HEATMAP_OPPORTUNITY_WEIGHT_BY_METRIC,
  STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
  buildStockHeatmapFetchMetrics,
  buildStockHeatmapOpportunityWeights,
  buildDefaultStockHeatmapFetchMetrics,
  metricsSignature,
  isDefaultStockHeatmapVisibleMetrics,
  isDefaultStockHeatmapFetchMetrics,
} from './stockHeatmapEligibility.js';

export {
  listingExchangeFromSymbol,
  companyPassesListingExchangeExclude,
  companyPassesCountryIsoInclude,
  companyPassesCountryIsoExclude,
  resolveCompanyCountryIso,
  normalizeCountryIso,
  inferCountryIsoFromListing,
  flagEmojiFromCountryIso,
  storedCountryIsoVariants,
  listingSuffixesForCountryIsos,
  dedupeCompaniesByIsin,
  issuerDedupeKey,
  pickPreferredIssuerListing,
  DEVELOPED_EX_US_COUNTRY_ISOS,
  DEVELOPED_ALLIED_COUNTRY_ISOS,
  companyMatchesNameKeywords,
  companyPassesNameKeywordInclude,
  companyPassesNameKeywordExclude,
} from './listingExchange.js';

export {
  LISTING_ROLE_BASIS,
  LISTING_ROLE_MAX_LISTINGS,
  normalizeIsin,
  normalizeListingSymbol,
  isOtcUsListingSymbol,
  groupIssuerListings,
  pickPrimaryListing,
  buildListingRoles,
  isSecondaryListing,
  preferredListingSymbol,
} from './issuerListings.js';

export {
  STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
  STOCK_HEATMAP_TOP_TRIAGE_6M_VIEW_ID,
  STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID,
  STOCK_HEATMAP_EX_US_REAL_ESTATE_VIEW_ID,
  STOCK_HEATMAP_EX_US_UTILITIES_VIEW_ID,
  STOCK_HEATMAP_EX_US_TELECOM_VIEW_ID,
  STOCK_HEATMAP_EX_US_ENERGY_VIEW_ID,
  STOCK_HEATMAP_EX_US_STAPLES_VIEW_ID,
  STOCK_HEATMAP_EX_US_BANKS_VIEW_ID,
  STOCK_HEATMAP_ALLIED_RARE_EARTHS_VIEW_ID,
  STOCK_HEATMAP_ALLIED_BATTERY_METALS_VIEW_ID,
  STOCK_HEATMAP_ALLIED_STRATEGIC_MINERALS_VIEW_ID,
  STOCK_HEATMAP_ALLIED_URANIUM_VIEW_ID,
  STOCK_HEATMAP_ALLIED_GOLD_PGM_VIEW_ID,
  STOCK_HEATMAP_SEMICONDUCTORS_VIEW_ID,
  STOCK_HEATMAP_MEXICO_VIEW_ID,
  STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID,
  STOCK_HEATMAP_SYSTEM_DEFAULT_VIEW_ID,
  STOCK_HEATMAP_SYSTEM_DEFAULT_COLUMNS,
  STOCK_HEATMAP_SYSTEM_DEFAULT_FETCH_METRICS,
  STOCK_HEATMAP_SYSTEM_DEFAULT_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_SYSTEM_LOSER_1Y_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER,
  STOCK_HEATMAP_SYSTEM_DEFAULT_METRIC_FILTERS,
  STOCK_HEATMAP_DEFIANT_LOSERS_METRIC_FILTERS,
  STOCK_HEATMAP_DEFIANT_LOSERS_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_OPPORTUNITY_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_EX_US_REAL_ESTATE_SECTORS,
  STOCK_HEATMAP_EX_US_UTILITIES_SECTORS,
  STOCK_HEATMAP_EX_US_TELECOM_SECTORS,
  STOCK_HEATMAP_EX_US_TELECOM_INDUSTRIES,
  STOCK_HEATMAP_EX_US_ENERGY_SECTORS,
  STOCK_HEATMAP_EX_US_STAPLES_SECTORS,
  STOCK_HEATMAP_EX_US_BANKS_SECTORS,
  STOCK_HEATMAP_EX_US_BANKS_INDUSTRIES,
  STOCK_HEATMAP_SEMICONDUCTORS_INDUSTRIES,
  STOCK_HEATMAP_EX_US_EXCLUDE_EXCHANGES,
  STOCK_HEATMAP_EX_US_INCLUDE_COUNTRY_ISOS,
  STOCK_HEATMAP_EX_US_EXCLUDE_COUNTRY_ISOS,
  STOCK_HEATMAP_EX_US_REAL_ESTATE_EXCLUDE_EXCHANGES,
  STOCK_HEATMAP_EX_US_REAL_ESTATE_INCLUDE_COUNTRY_ISOS,
  STOCK_HEATMAP_EX_US_REAL_ESTATE_EXCLUDE_COUNTRY_ISOS,
  STOCK_HEATMAP_MEXICO_INCLUDE_COUNTRY_ISOS,
  STOCK_HEATMAP_MEXICO_COLUMNS,
  STOCK_HEATMAP_MEXICO_SORTS,
  STOCK_HEATMAP_MEXICO_PRICE_RANGE_FILTERS,
  STOCK_HEATMAP_COUNTRY_MARKETS,
  STOCK_HEATMAP_COUNTRY_VIEW_IDS,
  stockHeatmapCountrySlug,
  stockHeatmapCountryViewId,
  isStockHeatmapCountryViewId,
  STOCK_HEATMAP_SYSTEM_DEFAULT_MARKET_SESSION,
  STOCK_HEATMAP_SYSTEM_VIEWS_RAW,
  STOCK_HEATMAP_SYSTEM_VIEW_IDS,
  isSystemStockHeatmapViewId,
  isDefaultSystemStockHeatmapViewId,
  normalizeSystemStockHeatmapViewId,
  getSystemStockHeatmapViewSlug,
  resolveSystemStockHeatmapViewId,
  getStockHeatmapSystemViewFetchPlan,
  normalizeStockHeatmapViewPayload,
  buildStockHeatmapSystemViewPublic,
} from './stockHeatmapViews.js';

export {
  STOCK_HEATMAP_METRIC_PLAN_TOP_TRIAGE_VIEW_ID,
  resolveStockHeatmapMetricPlan,
  validateStockHeatmapMetricPlan,
} from './stockHeatmapMetricPlan.js';

export {
  FILTER_RULE_MATCHERS,
  listIncludesValue,
  rowMatchesFilterRules,
} from './filterRuleMatching.js';

import {
  getJobs,
  getJobsMapByType,
  getJobsByCategory,
  getJobsByScope,
  getJobsByEnabledStatus,
  getJobsByPriority,
  getJobsByDependency,
  getJobsByTags,
  getJobById,
  getJobsByCron,
  getDailyJobs,
  getWeeklyJobs,
  getLargeCapJobs,
  getAllStocksJobs,
  getJobsInExecutionOrder,
  getJobsInCycleWorkflowOrder,
  getJobsWithScheduleInfo,
  validateJobType,
  getJobStatistics,
  jobTypes,
} from './jobs.js';
import {
  getEndpointTypes,
  getEndpointTypesMapByType,
  getEndpointTypesByCategory,
  getEndpointTypesByEnabledStatus,
  getEndpointTypeById,
  getEndpointTypeByPath,
  getEndpointTypeStatistics,
  validateEndpointType,
  endpointTypes,
} from './endpoints.js';
import {
  getMetrics,
  getMetricsMapByType,
  getMetricsByCategory,
  getMetricsByEnabledStatus,
  getMetricsByPriority,
  getMetricsByTags,
  getMetricById,
  getDividendMetrics,
  getMetricsByPriorityOrder,
  getMetricStatistics,
  validateMetric,
  getMetricsForAPI,
  metrics,
} from './metrics.js';

export default {
  // Job types
  getJobs,
  getJobsMapByType,
  getJobsByCategory,
  getJobsByScope,
  getJobsByEnabledStatus,
  getJobsByPriority,
  getJobsByDependency,
  getJobsByTags,
  getJobById,
  getJobsByCron,
  getDailyJobs,
  getWeeklyJobs,
  getLargeCapJobs,
  getAllStocksJobs,
  getJobsInExecutionOrder,
  getJobsInCycleWorkflowOrder,
  getJobsWithScheduleInfo,
  validateJobType,
  getJobStatistics,
  jobTypes,

  // Endpoint types
  getEndpointTypes,
  getEndpointTypesMapByType,
  getEndpointTypesByCategory,
  getEndpointTypesByEnabledStatus,
  getEndpointTypeById,
  getEndpointTypeByPath,
  getEndpointTypeStatistics,
  validateEndpointType,
  endpointTypes,

  // Metrics
  getMetrics,
  getMetricsMapByType,
  getMetricsByCategory,
  getMetricsByEnabledStatus,
  getMetricsByPriority,
  getMetricsByTags,
  getMetricById,
  getDividendMetrics,
  getMetricsByPriorityOrder,
  getMetricStatistics,
  validateMetric,
  getMetricsForAPI,
  metrics,
};
