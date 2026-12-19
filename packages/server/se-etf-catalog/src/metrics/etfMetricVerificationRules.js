import { ETF_APPLICABILITY } from "./etfCanonicalMetrics.js";

/** Canonical metrics that require a stated benchmark index. */
export const ETF_BENCHMARK_RELATIVE_METRIC_IDS = Object.freeze([
  "BETA_TO_BENCHMARK",
  "JENSENS_ALPHA",
  "TRACKING_DIFFERENCE",
  "TRACKING_ERROR",
]);

/** Subset that requires aligned benchmark return series (excludes EODHD Technicals beta fallback). */
export const ETF_BENCHMARK_RETURN_SERIES_METRIC_IDS = Object.freeze([
  "JENSENS_ALPHA",
  "TRACKING_DIFFERENCE",
  "TRACKING_ERROR",
]);

/**
 * Duplicate-source pairs: canonical vs provider reading the same EODHD field.
 * When both have numeric values they must agree within tolerance.
 */
export const ETF_METRIC_DUPLICATE_PAIRS = Object.freeze([
  {
    id: "expense_ratio_canonical_provider",
    metricA: "NET_EXPENSE_RATIO",
    metricB: "provider:etfExpenseRatio",
    absoluteTolerance: 1e-8,
    relativeTolerance: 1e-5,
    description: "Net expense ratio from ETF_Data.NetExpenseRatio",
  },
  {
    id: "aum_canonical_provider",
    metricA: "ASSETS_UNDER_MANAGEMENT",
    metricB: "provider:marketCap",
    absoluteTolerance: 1,
    relativeTolerance: 1e-6,
    description: "AUM from ETF_Data.TotalAssets",
  },
  {
    id: "turnover_canonical_provider",
    metricA: "PORTFOLIO_TURNOVER",
    metricB: "provider:etfTurnover",
    absoluteTolerance: 1e-8,
    relativeTolerance: 1e-5,
    description: "Portfolio turnover from ETF_Data.AnnualHoldingsTurnover",
  },
  {
    id: "distribution_yield_canonical_provider",
    metricA: "TRAILING_TTM_DISTRIBUTION_YIELD",
    metricB: "provider:dividendYield",
    absoluteTolerance: 1e-6,
    relativeTolerance: 1e-4,
    description: "Distribution yield from ETF_Data.Yield",
  },
  {
    id: "top10_canonical_provider",
    metricA: "TOP_TEN_HOLDINGS_CONCENTRATION",
    metricB: "provider:etfTop10Weight",
    absoluteTolerance: 1e-6,
    relativeTolerance: 1e-4,
    description: "Top-10 weight concentration",
  },
  {
    id: "return_1y_canonical_eodhd",
    metricA: "ONE_YEAR_NAV_TOTAL_RETURN",
    metricB: "etfReturn1Y",
    absoluteTolerance: 1e-6,
    relativeTolerance: 1e-4,
    description: "1Y total return from ETF_Data.Performance.Returns_1Y",
  },
  {
    id: "volatility_3y_canonical_eodhd",
    metricA: "ANNUALIZED_VOLATILITY",
    metricB: "etfVolatility3Y",
    absoluteTolerance: 1e-6,
    relativeTolerance: 1e-4,
    description: "3Y volatility from ETF_Data.Performance.3y_Volatility",
  },
  {
    id: "sharpe_3y_canonical_eodhd",
    metricA: "SHARPE_RATIO",
    metricB: "provider:etfSharpe3Y",
    absoluteTolerance: 1e-6,
    relativeTolerance: 1e-3,
    description: "3Y Sharpe from ETF_Data.Performance.3y_SharpRatio",
  },
  {
    id: "forward_pe_canonical_provider",
    metricA: "FORWARD_PE",
    metricB: "provider:peRatio",
    absoluteTolerance: 1e-4,
    relativeTolerance: 1e-3,
    description: "Forward P/E from portfolio Valuations_Growth",
  },
  {
    id: "avg_mkt_cap_canonical_provider",
    metricA: "WEIGHTED_AVERAGE_MARKET_CAP",
    metricB: "provider:etfAverageMktCap",
    absoluteTolerance: 1,
    relativeTolerance: 1e-6,
    description: "Average market cap from ETF_Data.Average_Mkt_Cap_Mil × 1e6",
  },
]);

/**
 * When metricA has a numeric value, metricB must also be numeric.
 */
export const ETF_METRIC_DEPENDENCY_RULES = Object.freeze([
  {
    id: "sharpe_requires_volatility",
    whenPresent: "SHARPE_RATIO",
    requiresPresent: "ANNUALIZED_VOLATILITY",
    description: "Sharpe ratio implies a volatility input",
  },
  {
    id: "sortino_requires_downside_deviation",
    whenPresent: "SORTINO_RATIO",
    requiresPresent: "DOWNSIDE_DEVIATION",
    description: "Sortino ratio implies downside deviation was computed",
  },
  {
    id: "calmar_requires_drawdown",
    whenPresent: "CALMAR_RATIO",
    requiresPresent: "MAXIMUM_DRAWDOWN",
    description: "Calmar ratio implies maximum drawdown was computed",
  },
]);

/** Null reasons treated as equivalent within a benchmark group. */
export const ETF_BENCHMARK_NULL_REASON_GROUPS = Object.freeze([
  Object.freeze(["NO_BENCHMARK", "NOT_APPLICABLE"]),
  Object.freeze(["INSUFFICIENT_HISTORY", "MISSING_INPUT"]),
]);

export const ETF_METRIC_VERIFICATION_RULE_KINDS = Object.freeze({
  DUPLICATE_PAIR: "duplicate_pair",
  BENCHMARK_COHERENCE: "benchmark_coherence",
  DEPENDENCY: "dependency",
  STALE_VERSION: "stale_version",
});

/** Registry metadata used by static audits. */
export const ETF_METRIC_VERIFICATION_MANIFEST = Object.freeze({
  duplicatePairCount: ETF_METRIC_DUPLICATE_PAIRS.length,
  dependencyRuleCount: ETF_METRIC_DEPENDENCY_RULES.length,
  benchmarkMetricCount: ETF_BENCHMARK_RELATIVE_METRIC_IDS.length,
  benchmarkApplicability: ETF_APPLICABILITY.BENCHMARK_RELATIVE,
});
