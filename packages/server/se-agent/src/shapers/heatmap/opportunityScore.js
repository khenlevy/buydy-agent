/** Scores each heatmap company from its ranking percentiles (weighted or geometric mean) and sorts best first. */
import { transformPercentileForRanking } from "@buydy/iso-business-types";
import { readCompanyPercentile } from "../agentScreenRank.js";
import { metricsMeta } from "./metricsMeta.js";

const rankingPercentile = (company, metricKey) =>
  transformPercentileForRanking(metricKey, readCompanyPercentile(company, metricKey), metricsMeta);

/** Weighted mean over metrics with a percentile (default weight 1); 0 when none has one. */
function weightedScore(company, scoredMetrics, weights) {
  let totalWeight = 0;
  let weightedSum = 0;
  for (const metricKey of scoredMetrics) {
    const percentile = rankingPercentile(company, metricKey);
    const weight = weights[metricKey] ?? 1;
    if (percentile != null && !Number.isNaN(percentile)) {
      weightedSum += percentile * weight;
      totalWeight += weight;
    }
  }
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

/** Geometric mean; any missing or non-positive percentile scores 0. */
function geometricScore(company, scoredMetrics) {
  const values = scoredMetrics.map((metricKey) => {
    const percentile = rankingPercentile(company, metricKey);
    if (percentile == null || Number.isNaN(percentile) || percentile <= 0) return 0;
    return percentile;
  });
  if (values.some((v) => v === 0)) return 0;
  const logSum = values.reduce((sum, v) => sum + Math.log(v), 0);
  return Math.exp(logSum / values.length);
}

const roundScore = (score) =>
  typeof score === "number" && Number.isFinite(score) ? Math.round(score * 10000) / 10000 : null;

/**
 * @param {Array<Record<string, unknown>>} companies heatmap API companies
 * @param {{ scoredMetrics?: string[], weights?: Record<string, number>, method?: string }} rank
 */
export function attachOpportunityRanks(companies, rank = {}) {
  const scoredMetrics = Array.isArray(rank.scoredMetrics) ? rank.scoredMetrics : [];
  if (scoredMetrics.length === 0) return companies;

  const weights = rank.weights && typeof rank.weights === "object" ? rank.weights : {};
  const score =
    rank.method === "geometric"
      ? (company) => geometricScore(company, scoredMetrics)
      : (company) => weightedScore(company, scoredMetrics, weights);

  return companies
    .map((company) => ({ ...company, opportunityScore: roundScore(score(company)) }))
    .sort((a, b) => (b.opportunityScore || 0) - (a.opportunityScore || 0));
}
