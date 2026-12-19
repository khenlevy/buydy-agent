/**
 * ETF side-by-side compare: the curated slice of the metric bank a person can
 * add to a comparison, plus presets and display metadata. Pure and browser-safe.
 *
 * Only provider metrics with label percentiles are listed (every heatmap UI
 * metric has them), so each cell can show a raw value and a peer percentile.
 * Left out on purpose (checked on prod data, Dec 2026): valuation and bond
 * metrics (P/E, P/B, projected growth, duration, credit quality and yield to
 * maturity came back MISSING_INPUT for SCHD, VYM, DGRO, BND and AGG), and
 * DrawdownFrom52WHigh (its direction is an opportunity signal, not "better"
 * in a side-by-side read).
 */
import { ETF_PROVIDER_METRIC_DEFINITIONS } from "../metrics/etfProviderMetrics.js";
import { ETF_METRIC_UNITS } from "../metrics/etfMetricBankConstants.js";
import { buildHeatmapMetricDisplayProps } from "../metrics/etfHeatmapDisplay.js";

/** Compare groups, in display order. Each lists heatmap UI metric ids (sourceMetricId). */
export const ETF_COMPARE_METRIC_GROUPS = Object.freeze([
  { id: "costs", label: "Costs", metricIds: ["etfExpenseRatio", "etfTurnover"] },
  { id: "income", label: "Income", metricIds: ["dividendYield"] },
  { id: "size", label: "Size", metricIds: ["marketCap", "etfHoldingsCount"] },
  {
    id: "returns",
    label: "Returns",
    metricIds: ["etfReturnYTD", "etfReturn1Y", "etfReturn3Y", "etfReturn5Y", "etfReturn10Y"],
  },
  {
    id: "risk",
    label: "Risk",
    metricIds: ["etfVolatility1Y", "etfVolatility3Y", "etfSharpe3Y", "etfBeta"],
  },
  {
    id: "concentration",
    label: "Concentration",
    metricIds: ["etfTop10Weight", "etfLargestHoldingWeight"],
  },
  {
    id: "exposure",
    label: "Exposure",
    metricIds: [
      "etfStockUsNetAssets",
      "etfStockNonUsNetAssets",
      "etfBondNetAssets",
      "etfTechnologyWeight",
      "etfHealthcareWeight",
      "etfFinancialServicesWeight",
    ],
  },
]);

/** What a first-time visitor sees: the questions most side-by-side searches ask. */
export const ETF_COMPARE_DEFAULT_METRIC_IDS = Object.freeze([
  "etfExpenseRatio",
  "dividendYield",
  "marketCap",
  "etfReturn1Y",
  "etfReturn5Y",
  "etfVolatility3Y",
  "etfTop10Weight",
  "etfHoldingsCount",
]);

/** One-tap metric sets. */
export const ETF_COMPARE_PRESETS = Object.freeze([
  {
    id: "essentials",
    label: "Essentials",
    metricIds: ETF_COMPARE_DEFAULT_METRIC_IDS,
  },
  {
    id: "income",
    label: "Income",
    metricIds: [
      "dividendYield",
      "etfExpenseRatio",
      "etfReturn5Y",
      "etfVolatility3Y",
      "etfTop10Weight",
    ],
  },
  {
    id: "risk-return",
    label: "Risk vs return",
    metricIds: [
      "etfReturn1Y",
      "etfReturn3Y",
      "etfReturn5Y",
      "etfVolatility3Y",
      "etfSharpe3Y",
      "etfBeta",
    ],
  },
  {
    id: "concentration",
    label: "Concentration",
    metricIds: [
      "etfTop10Weight",
      "etfLargestHoldingWeight",
      "etfHoldingsCount",
      "etfTechnologyWeight",
    ],
  },
]);

export const ETF_COMPARE_MAX_METRICS = 14;

const DEF_BY_UI_ID = new Map(ETF_PROVIDER_METRIC_DEFINITIONS.map((d) => [d.sourceMetricId, d]));

/**
 * How a stored value reads, so the client formats it without guessing:
 * `fraction` 0.0003 = 0.03%, `usd`, `multiple`, `count`, `number`.
 * etf_metrics stores every percentage as a fraction: `percentPoints` in a bank
 * definition describes the EODHD source scale, which the bank divides by 100.
 *
 * @param {{ unit?: string|null, format?: string|null }} def
 */
export function resolveEtfCompareValueFormat(def) {
  if (def?.format === "percentPoints" || def?.format === "percent") return "fraction";
  if (def?.unit === ETF_METRIC_UNITS.PERCENT) return "fraction";
  if (def?.unit === ETF_METRIC_UNITS.USD) return "usd";
  if (def?.unit === ETF_METRIC_UNITS.MULTIPLE) return "multiple";
  if (def?.unit === ETF_METRIC_UNITS.COUNT) return "count";
  return "number";
}

/**
 * @param {string} uiMetricId
 */
export function buildEtfCompareMetricDef(uiMetricId) {
  const def = DEF_BY_UI_ID.get(uiMetricId);
  if (!def) return null;
  const group = ETF_COMPARE_METRIC_GROUPS.find((g) => g.metricIds.includes(uiMetricId));
  const display = buildHeatmapMetricDisplayProps(def);
  return {
    id: uiMetricId,
    bankMetricId: def.metricId,
    label: def.label,
    description: def.description ?? null,
    group: group?.id ?? null,
    groupLabel: group?.label ?? null,
    rankingDirection: display.rankingDirection,
    lowerIsBetter: display.lowerIsBetter,
    visualFamily: display.visualFamily,
    valueFormat: resolveEtfCompareValueFormat(def),
  };
}

/** Every metric a person can add, with display metadata. */
export function buildEtfCompareMetricCatalog() {
  return ETF_COMPARE_METRIC_GROUPS.flatMap((g) => g.metricIds)
    .map((id) => buildEtfCompareMetricDef(id))
    .filter(Boolean);
}

const COMPARE_IDS = new Set(ETF_COMPARE_METRIC_GROUPS.flatMap((g) => g.metricIds));

/** @param {string} uiMetricId */
export function isEtfCompareMetricId(uiMetricId) {
  return COMPARE_IDS.has(uiMetricId);
}
