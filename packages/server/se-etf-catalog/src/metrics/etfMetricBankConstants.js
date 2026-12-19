/** Version stamp persisted on every etf_metrics record. */
export const ETF_METRICS_V1_0 = "ETF_METRICS_V1.0";

export const ETF_METRIC_NULL_REASONS = Object.freeze([
  "NOT_APPLICABLE",
  "INSUFFICIENT_HISTORY",
  "NO_BENCHMARK",
  "INSUFFICIENT_COVERAGE",
  "MISSING_INPUT",
  "STALE_INPUT",
  "NON_COMPARABLE_STRUCTURE",
  "CALCULATION_ERROR",
]);

export const ETF_METRIC_RANKING_DIRECTIONS = Object.freeze({
  HIGHER_IS_BETTER: "HIGHER_IS_BETTER",
  LOWER_IS_BETTER: "LOWER_IS_BETTER",
  DESCRIPTIVE: "DESCRIPTIVE",
  TARGET_DEPENDENT: "TARGET_DEPENDENT",
});

export const ETF_METRIC_SOURCES = Object.freeze({
  CANONICAL: "canonical",
  EODHD: "eodhd",
  BUYDY: "buydy",
});

export const ETF_METRIC_UNITS = Object.freeze({
  PERCENT: "percent",
  /** Stored as decimal fraction (0.12 = 12%). */
  PERCENT_POINTS: "percentPoints",
  MULTIPLE: "multiple",
  USD: "usd",
  YEARS: "years",
  COUNT: "count",
  RATIO: "ratio",
  BPS: "bps",
});

/** Minimum valid trading days for 90D ADV (spec: 45). */
export const ADV_90D_MIN_TRADING_DAYS = 45;

/** Minimum valid trading days for 30D spread/premium (spec: 15). */
export const SPREAD_30D_MIN_TRADING_DAYS = 15;
