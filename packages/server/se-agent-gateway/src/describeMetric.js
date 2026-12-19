import {
  getMetricsForAPI,
  getMetricsMapByType,
  shouldInvertPercentileCategory,
} from "@buydy/iso-business-types";

function nested(source, segments) {
  let cursor = source;
  for (const segment of segments) {
    if (cursor == null || typeof cursor !== "object") return undefined;
    cursor = cursor[segment];
  }
  return cursor;
}

export function describeMetric(metricId) {
  const id = String(metricId || "").trim();
  const metric = getMetricsMapByType()[id];
  if (!metric || metric.enabled === false) {
    return {
      error: "unknown_metric",
      metricId: id,
      hint: "Call discover or list the heatmap available metrics before using an id.",
    };
  }
  const higherIsBetter = !shouldInvertPercentileCategory(metric.category);
  return {
    id: metric.id,
    name: metric.displayName || metric.label || metric.id,
    unit: metric.unit || null,
    category: metric.category || null,
    dbField: metric.dbField || null,
    applicableTo: ["stock"],
    higherIsBetter,
    peerComparison: { supported: true, groups: ["sector", "industry"] },
    invalidWhen: [
      "The calculator did not store a number. The field is absent or null. Do not replace it with zero.",
    ],
    definition: metric.description || null,
  };
}

export function listMetricSummaries(category) {
  const wanted = String(category || "").trim();
  return getMetricsForAPI()
    .filter((metric) => metric.enabled !== false)
    .filter((metric) => !wanted || metric.category === wanted)
    .map((metric) => ({
      id: metric.id,
      category: metric.category,
      unit: metric.unit || null,
      higherIsBetter: !shouldInvertPercentileCategory(metric.category),
    }));
}

/**
 * Same raw and percentile paths as heatmapQueryBuilder.buildCompanyResponse.
 *
 * @param {object} company Metrics document shape `{ symbol, metrics }`
 * @param {string} metricId
 * @param {"sector"|"industry"} [groupBy]
 */
export function projectAssetMetric(company, metricId, groupBy = "sector") {
  const described = describeMetric(metricId);
  if (described.error) return described;
  const segments = String(described.dbField || "")
    .split(".")
    .filter(Boolean);
  const percentileRoot =
    groupBy === "industry"
      ? company?.metrics?.percentiles?.industry
      : company?.metrics?.percentiles?.sector;
  const rawValue = nested(company?.metrics, segments);
  const percentileValue = nested(percentileRoot, segments);
  return {
    symbol: company?.symbol || null,
    metricId: described.id,
    raw: rawValue !== undefined ? rawValue : null,
    percentile: percentileValue !== undefined ? percentileValue : null,
    peerGroup: groupBy === "industry" ? "industry" : "sector",
    higherIsBetter: described.higherIsBetter,
    dbField: described.dbField,
  };
}
