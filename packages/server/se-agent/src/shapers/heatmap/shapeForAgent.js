/** Shapes a heatmap API response into the compact frame the agent reads (capped rows, selected metric keys). */
import { metricsMeta } from "./metricsMeta.js";

const MAX_ROWS = 25;

/** Metrics to keep per row: explicit visible metrics, else the heatmap's own list. */
function selectedMetricsFor(heatmap, options) {
  if (Array.isArray(options.visibleMetrics) && options.visibleMetrics.length > 0) {
    return options.visibleMetrics;
  }
  return Array.isArray(heatmap?.metrics) ? heatmap.metrics : [];
}

/** Keeps selected metric keys (and their dbField alias); the whole object when none matches. */
function pickSelectedKeys(obj, selectedMetrics) {
  if (!obj || typeof obj !== "object") return {};
  if (selectedMetrics.length === 0) return obj;
  const out = {};
  for (const metricKey of selectedMetrics) {
    if (obj[metricKey] !== undefined) out[metricKey] = obj[metricKey];
    const dbField = metricsMeta[metricKey]?.dbField;
    if (dbField && obj[dbField] !== undefined) out[dbField] = obj[dbField];
  }
  return Object.keys(out).length > 0 ? out : obj;
}

function shapeCompany(company, selectedMetrics) {
  return {
    symbol: company.symbol,
    name: company.name || null,
    sector: company.sector || null,
    industry: company.industry || null,
    countryISO: company.countryISO || null,
    isin: company.isin || null,
    marketCap: company.marketCap ?? null,
    percentiles: pickSelectedKeys(company.percentiles, selectedMetrics),
    raw: pickSelectedKeys(company.raw, selectedMetrics),
    dcfQuality: company.dcfQuality ?? company.metrics?.valuationDCF?.quality ?? null,
    cashQuality: company.cashQuality ?? company.metrics?.cashQuality ?? null,
    opportunityScore: company.opportunityScore ?? null,
    metricCoverage: company.metricCoverage ?? null,
  };
}

/**
 * @param {Record<string, unknown>} heatmap
 * @param {number} [limit=25]
 * @param {{ visibleMetrics?: string[] }} [options]
 */
export function shapeHeatmapForAgent(heatmap, limit = MAX_ROWS, options = {}) {
  const companies = Array.isArray(heatmap?.companies) ? heatmap.companies : [];
  const cap = Math.min(Math.max(Number(limit) || MAX_ROWS, 1), MAX_ROWS);
  const selectedMetrics = selectedMetricsFor(heatmap, options);

  return {
    viewId: heatmap?.viewId ?? null,
    viewName: heatmap?.viewName ?? null,
    group: heatmap?.group ?? null,
    groupBy: heatmap?.groupBy ?? null,
    metrics: selectedMetrics,
    universeCountBeforeFilter: heatmap?.universeCountBeforeFilter ?? companies.length,
    matchedCountAfterFilter: companies.length,
    pagination: heatmap?.pagination || null,
    completenessFallback: heatmap?.completenessFallback === true,
    rankOrder: Array.isArray(heatmap?.rankOrder) ? heatmap.rankOrder : null,
    companies: companies.slice(0, cap).map((company) => shapeCompany(company, selectedMetrics)),
  };
}
