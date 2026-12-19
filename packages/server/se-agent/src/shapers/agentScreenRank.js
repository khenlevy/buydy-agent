import { getMetricsMapByType, transformPercentileForRanking } from "@buydy/iso-business-types";
import { getNestedValue } from "@buydy/iso-js";

const metricsMeta = getMetricsMapByType();

/** Stored yield and short-window growth the triage columns do not already fetch. */
export const AGENT_BREADTH_METRICS = Object.freeze([
  "DividendYieldCurrent",
  "DividendYield3M",
  "DividendYield6M",
  "EBITDAGrowth3M",
]);

function horizonWeight(id) {
  const text = String(id || "");
  if (/10Y/.test(text)) return 0.15;
  if (/5Y/.test(text)) return 0.25;
  if (/3Y/.test(text)) return 0.4;
  if (/2Y/.test(text)) return 0.55;
  if (/1Y/.test(text)) return 1;
  if (/6M/.test(text)) return 1.6;
  if (/3M/.test(text)) return 2.5;
  if (/1M/.test(text)) return 3.5;
  if (/1W/.test(text)) return 4;
  return 1;
}

function familyWeight(id, meta) {
  if (meta?.type === "currency") return 0;
  if (/Yield/.test(id)) return 3;
  if (/Growth/.test(id)) return 1.3;
  if (String(id).startsWith("PriceChange")) return 1.2;
  if (String(id).startsWith("PriceToEarnings") || id === "ValuationDCF_Upside") return 1.1;
  if (meta?.category === "periodLowGap") return 1;
  if (meta?.category === "debt" || meta?.category === "leverage") return 0.8;
  return 1;
}

/** Shorter window above a longer one. Yield above a dollar level. A dollar metric weighs 0. */
export function agentMetricWeight(id) {
  const meta = metricsMeta[id];
  const family = familyWeight(id, meta);
  if (!(family > 0)) return 0;
  return Math.round(family * horizonWeight(id) * 100) / 100;
}

export function readCompanyPercentile(company, metricKey) {
  const flat = company?.percentiles?.[metricKey];
  if (flat != null && flat !== "" && Number.isFinite(Number(flat))) return Number(flat);
  const dbField = metricsMeta[metricKey]?.dbField || metricKey;
  const nested = getNestedValue(company?.percentiles || {}, String(dbField).split("."));
  if (nested != null && nested !== "" && Number.isFinite(Number(nested))) return Number(nested);
  return null;
}

/**
 * Weighted peer percentile times coverage. A missing metric, including DCF, is skipped.
 * A thin row cannot outrank a name that has most of the same metrics stored.
 * @returns {{ score: number|null, coverage: number|null }}
 */
export function scoreStoredMetrics(company, metricIds) {
  let weightedSum = 0;
  let presentWeight = 0;
  let totalWeight = 0;
  const seen = new Set();
  for (const id of metricIds || []) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const weight = agentMetricWeight(id);
    if (!(weight > 0)) continue;
    totalWeight += weight;
    const percentile = transformPercentileForRanking(
      id,
      readCompanyPercentile(company, id),
      metricsMeta
    );
    if (percentile == null || Number.isNaN(percentile)) continue;
    weightedSum += percentile * weight;
    presentWeight += weight;
  }
  if (!(presentWeight > 0) || !(totalWeight > 0)) return { score: null, coverage: null };
  const coverage = presentWeight / totalWeight;
  return {
    score: Math.round((weightedSum / presentWeight) * coverage * 10000) / 10000,
    coverage: Math.round(coverage * 10000) / 10000,
  };
}

export function attachAgentScreenRanks(companies, metricIds) {
  return (Array.isArray(companies) ? companies : [])
    .map((company) => {
      const ranked = scoreStoredMetrics(company, metricIds);
      return {
        ...company,
        opportunityScore: ranked.score,
        metricCoverage: ranked.coverage,
      };
    })
    .sort((a, b) => {
      const left = a.opportunityScore;
      const right = b.opportunityScore;
      if (left == null && right == null) {
        return String(a.symbol || "").localeCompare(String(b.symbol || ""));
      }
      if (left == null) return 1;
      if (right == null) return -1;
      if (right !== left) return right - left;
      return String(a.symbol || "").localeCompare(String(b.symbol || ""));
    });
}
