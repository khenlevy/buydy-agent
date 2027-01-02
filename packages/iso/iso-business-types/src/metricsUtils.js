/**
 * Metrics Utilities
 *
 * Shared utilities to ensure consistent metric handling across jobs and APIs.
 * This ensures single source of truth for all metric operations.
 */

import {
  getMetricsByEnabledStatus,
  getMetricsMapByType,
  getMetrics,
} from './metrics.js';

/**
 * Currency code alias map for normalization
 */
const CURRENCY_ALIAS_MAP = {
  USD: 'USD',
  US: 'USD',
  'US DOLLAR': 'USD',
  'U.S. DOLLAR': 'USD',
  'UNITED STATES DOLLAR': 'USD',
  'AMERICAN DOLLAR': 'USD',
  EUR: 'EUR',
  EURO: 'EUR',
  GBP: 'GBP',
  'BRITISH POUND': 'GBP',
  'POUND STERLING': 'GBP',
  CAD: 'CAD',
  'CANADIAN DOLLAR': 'CAD',
  AUD: 'AUD',
  'AUSTRALIAN DOLLAR': 'AUD',
  NZD: 'NZD',
  'NEW ZEALAND DOLLAR': 'NZD',
  CHF: 'CHF',
  'SWISS FRANC': 'CHF',
  SEK: 'SEK',
  NOK: 'NOK',
  DKK: 'DKK',
  JPY: 'JPY',
  'JAPANESE YEN': 'JPY',
  HKD: 'HKD',
  SGD: 'SGD',
  INR: 'INR',
  'INDIAN RUPEE': 'INR',
  CNY: 'CNY',
  'CHINESE YUAN': 'CNY',
  KRW: 'KRW',
  'SOUTH KOREAN WON': 'KRW',
  BRL: 'BRL',
  'BRAZILIAN REAL': 'BRL',
  MXN: 'MXN',
  'MEXICAN PESO': 'MXN',
  ZAR: 'ZAR',
  ZAC: 'ZAR', // Common typo/variant for ZAR (South African Rand)
  'SOUTH AFRICAN RAND': 'ZAR',
  PLN: 'PLN',
  'POLISH ZLOTY': 'PLN',
};

/**
 * Normalize currency code to standard 3-letter ISO format
 * Handles various input formats and aliases
 * @param {string|null|undefined} input - Currency code input
 * @returns {string|null} Normalized 3-letter currency code or null if invalid
 */
export function normalizeCurrencyCode(input) {
  if (input === null || input === undefined) {
    return null;
  }
  const raw = String(input).trim();
  if (!raw) {
    return null;
  }

  const upper = raw.toUpperCase();
  if (CURRENCY_ALIAS_MAP[upper]) {
    return CURRENCY_ALIAS_MAP[upper];
  }

  const letterOnly = upper.replace(/[^A-Z]/g, '');
  if (!letterOnly) {
    return null;
  }

  if (CURRENCY_ALIAS_MAP[letterOnly]) {
    return CURRENCY_ALIAS_MAP[letterOnly];
  }

  if (letterOnly.length === 3) {
    return letterOnly;
  }

  const firstThree = letterOnly.slice(0, 3);
  if (firstThree.length === 3) {
    return firstThree;
  }

  return null;
}

/**
 * Valuation reason code: the statement amounts change currency between periods, so no value can be
 * computed. The scanner stores it with N/A; the trading agent must not sell on it.
 */
export const STATEMENT_CURRENCY_MIXED = 'STATEMENT_CURRENCY_MIXED';

/**
 * Pence, cents and agorot quotes. `GBp` is the conventional pence mark; uppercasing it
 * would look like pounds, so it is matched before the alias map.
 *
 * @param {string|null|undefined} currencyCode raw source currency, before alias collapse
 * @returns {number} `0.01` for ZAC, GBX, GBp, and ILA; otherwise `1`
 */
export function quoteMinorUnitScale(currencyCode) {
  const raw = String(currencyCode ?? '').trim();
  if (!raw) return 1;
  if (raw === 'GBp') return 0.01;
  const upper = raw.toUpperCase();
  if (upper === 'ZAC' || upper === 'GBX' || upper === 'ILA') return 0.01;
  return 1;
}

const MINOR_QUOTE_CURRENCY = Object.freeze({
  GBP: 'GBX',
  ZAR: 'ZAC',
  ILS: 'ILA',
});

/**
 * Pence, cents or agorot code of a major currency; null for a currency quoted in its major unit.
 *
 * @param {string|null|undefined} majorCurrency
 * @returns {string|null}
 */
export function minorQuoteCurrencyOf(majorCurrency) {
  const code = String(majorCurrency ?? '')
    .trim()
    .toUpperCase();
  return Object.hasOwn(MINOR_QUOTE_CURRENCY, code)
    ? MINOR_QUOTE_CURRENCY[code]
    : null;
}

/**
 * Major-unit code after a minor-unit quote has been scaled.
 * ZAC becomes ZAR. GBX and GBp become GBP. ILA (agorot) becomes ILS. Anything else is normalized as usual.
 *
 * @param {string|null|undefined} currencyCode
 * @returns {string|null}
 */
export function majorCurrencyForQuote(currencyCode) {
  const raw = String(currencyCode ?? '').trim();
  if (!raw) return null;
  if (raw === 'GBp' || raw.toUpperCase() === 'GBX') return 'GBP';
  if (raw.toUpperCase() === 'ZAC') return 'ZAR';
  if (raw.toUpperCase() === 'ILA') return 'ILS';
  return normalizeCurrencyCode(currencyCode);
}

/**
 * Get enabled metrics that have calculators available
 * This ensures we only process metrics that can actually be calculated
 */
export function getCalculableMetrics() {
  const enabledMetrics = getMetricsByEnabledStatus(true);

  // Define which metrics have calculator functions available
  const calculableMetricIds = [
    'DividendYieldCurrent',
    'DividendYield3M',
    'DividendYield6M',
    'DividendGrowth3M',
    'DividendGrowth6M',
    'DividendGrowth1Y',
    'DividendGrowth3Y',
    'DividendGrowth5Y',
    'DividendGrowth10Y',
    // Debt-to-Equity
    'DebtToEquityCurrent',
    'DebtToEquityChange3M',
    'DebtToEquityChange6M',
    'DebtToEquityChange1Y',
    'DebtToEquityChange2Y',
    // Net Debt/EBITDA
    'NetDebtToEBITDACurrent',
    'NetDebtToEBITDAChange3M',
    'NetDebtToEBITDAChange6M',
    'NetDebtToEBITDAChange1Y',
    'NetDebtToEBITDAChange2Y',
    // EBITDA
    'EBITDACurrent',
    'EBITDAGrowth3M',
    'EBITDAGrowth6M',
    'EBITDAGrowth1Y',
    'EBITDAGrowth2Y',
    // Net Debt
    'NetDebtCurrent',
    'NetDebtChange3M',
    'NetDebtChange6M',
    'NetDebtChange1Y',
    'NetDebtChange2Y',
    'GrossMarginCurrent',
    'EBITMarginCurrent',
    'EBITMarginChange1Y',
    'OpexToSalesCurrent',
    'GrossToEbitSpreadCurrent',
    'FCFYieldCurrent',
    'FCFMarginCurrent',
    'FCFMarginChange1Y',
    'CapexToSalesCurrent',
    'CapexToOcf',
    'LastEpsSurprisePct',
    'DaysSinceEarnings',
    'EpsEstimateRevision30D',
    'EpsEstimateRevision90D',
    'EpsRevisionBreadth30D',
    'InsiderNetBuyRatio180D',
    'FCFConversionCurrent',
    'AccrualGapToSalesCurrent',
    'ROECurrent',
    'RoeCashGapCurrent',
    'InterestCoverageCurrent',
    'CashROECurrent',
    'OpexToGrossProfitCurrent',
    'CfoToNetIncomeCurrent',
    // Price Change
    'PriceChange1W',
    'PriceChange10D',
    'PriceChange1M',
    'PriceChange3M',
    'PriceChange6M',
    'PriceChange1Y',
    // Signed distance from the latest adjusted close to the prior period low
    'DistanceFrom5YLow',
    'DistanceFrom1YLow',
    'DistanceFrom6MLow',
    // Price-to-Earnings
    'PriceToEarningsCurrent',
    'PriceToEarningsChange1M',
    'PriceToEarningsChange3M',
    'PriceToEarningsChange6M',
    'PriceToEarningsChange1Y',
    // Valuation metrics
    'ValuationDCF_Upside',
    'ValuationLynch_Upside',
    'EvToEbitdaCurrent',
    'MultipleCompression1Y',
    'DistFrom52wHigh',
  ];

  return enabledMetrics.filter((metric) =>
    calculableMetricIds.includes(metric.id),
  );
}

/**
 * Get default metrics for API responses
 * This ensures APIs use the same metrics as jobs
 */
export function getDefaultMetricsForAPI() {
  const calculableMetrics = getCalculableMetrics();
  return calculableMetrics.map((metric) => metric.dbField);
}

/**
 * Get metrics configuration for jobs
 * This ensures jobs process the same metrics as APIs
 */
export function getMetricsConfigForJobs() {
  const calculableMetrics = getCalculableMetrics();
  const metricsMap = getMetricsMapByType();

  return {
    metrics: calculableMetrics,
    metricsMap,
    metricIds: calculableMetrics.map((m) => m.id),
    dbFields: calculableMetrics.map((m) => m.dbField),
    apiFields: calculableMetrics.map((m) => m.apiField),
  };
}

/**
 * Validate that requested metrics exist in enum
 * This ensures APIs only process valid metrics
 */
export function validateMetrics(metricIds) {
  const allMetrics = getMetrics();

  const isMetricMatch = (candidate, metric) =>
    metric.dbField === candidate ||
    metric.apiField === candidate ||
    metric.id === candidate ||
    metric.key === candidate;

  const validMetrics = metricIds.filter((candidate) =>
    allMetrics.some((metric) => isMetricMatch(candidate, metric)),
  );

  const invalidMetrics = metricIds.filter(
    (candidate) => !validMetrics.includes(candidate),
  );

  return {
    valid: validMetrics,
    invalid: invalidMetrics,
    isValid: invalidMetrics.length === 0,
  };
}

/**
 * Get metric display information for UI
 * This ensures UI shows consistent metric information
 */
export function getMetricDisplayInfo(metricIds) {
  const metricsMap = getMetricsMapByType();

  return metricIds.map((id) => {
    const metric = metricsMap[id];
    return {
      id: id,
      field: id,
      label: metric?.label || id,
      displayName: metric?.displayName || id,
      description: metric?.description || '',
      unit: metric?.unit || '',
      type: metric?.type || 'unknown',
    };
  });
}

/**
 * Get calculator mapping for jobs
 * This ensures jobs use the correct calculator functions
 */
export function getCalculatorMapping() {
  return {
    DividendYieldCurrent: 'DividendYieldCurrent',
    DividendGrowth3Y: 'DividendGrowth3Y',
    DividendGrowth5Y: 'DividendGrowth5Y',
    DividendGrowth10Y: 'DividendGrowth10Y',
  };
}

/**
 * Log metrics configuration for debugging
 * This helps verify that jobs and APIs are using the same metrics
 */
export function logMetricsConfiguration(_context = '') {
  return getMetricsConfigForJobs();
}

/** Price-change metrics used by heatmap sliders and digest decliner filter (from metrics.json). */
export { PERFORMANCE_PRICE_CHANGE_METRIC_IDS as HEATMAP_PRICE_CHANGE_METRIC_KEYS } from './priceMetricIds.js';
import { PERFORMANCE_PRICE_CHANGE_METRIC_IDS as HEATMAP_PRICE_CHANGE_METRIC_KEYS } from './priceMetricIds.js';
import { STOCK_PERIOD_LOW_GAP_METRIC_ID_SET } from './periodLowMetricIds.js';

export function isHeatmapContextOnlyMetric(metricKey) {
  return HEATMAP_PRICE_CHANGE_METRIC_KEYS.includes(metricKey);
}

const HEATMAP_EMAIL_EXCLUDED_PERIOD_SUFFIXES = ['2Y', '3Y', '5Y', '10Y'];

export function isHeatmapMetricLongerThanOneYear(metricKey) {
  return HEATMAP_EMAIL_EXCLUDED_PERIOD_SUFFIXES.some((suffix) =>
    metricKey.includes(suffix),
  );
}

/** Ranking metrics for daily heatmap email — excludes price columns and >1Y periods. */
export function getHeatmapEmailRankingMetrics() {
  const defaultMetrics = getDefaultMetricsForAPI();
  return defaultMetrics.filter((m) => {
    if (isHeatmapContextOnlyMetric(m)) return false;
    if (STOCK_PERIOD_LOW_GAP_METRIC_ID_SET.has(m)) return false;
    if (isHeatmapMetricLongerThanOneYear(m)) return false;
    return true;
  });
}

/**
 * Decliner price gate for digest email: down in [-100%, 0%] on any 1W–1Y period (OR).
 * Values are decimals (e.g. -0.15 = -15%).
 */
export function passesHeatmapDeclinerPriceFilter(
  rawMetrics,
  { minDecimal = -1, maxDecimal = 0 } = {},
) {
  const raw = rawMetrics || {};
  for (const metricKey of HEATMAP_PRICE_CHANGE_METRIC_KEYS) {
    const v = raw[metricKey];
    if (v != null && !Number.isNaN(v) && v >= minDecimal && v <= maxDecimal) {
      return true;
    }
  }
  return false;
}
