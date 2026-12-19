import { ETF_CANONICAL_METRIC_DEFINITIONS } from "./etfCanonicalMetrics.js";
import { ETF_PROVIDER_METRIC_DEFINITIONS } from "./etfProviderMetrics.js";
import { ETF_METRICS_V1_0 } from "./etfMetricBankConstants.js";

export const ETF_METRIC_BANK_DEFINITIONS = Object.freeze([
  ...ETF_CANONICAL_METRIC_DEFINITIONS,
  ...ETF_PROVIDER_METRIC_DEFINITIONS,
]);

const METRIC_MAP = new Map(ETF_METRIC_BANK_DEFINITIONS.map((d) => [d.metricId, d]));

export function getEtfMetricBankDefinition(metricId) {
  return METRIC_MAP.get(metricId) || null;
}

export function getAllEtfMetricBankMetricIds() {
  return ETF_METRIC_BANK_DEFINITIONS.map((d) => d.metricId);
}

export function getCanonicalMetricIds() {
  return ETF_CANONICAL_METRIC_DEFINITIONS.map((d) => d.metricId);
}

export function getProviderMetricIds() {
  return ETF_PROVIDER_METRIC_DEFINITIONS.map((d) => d.metricId);
}

export function isCurrentMetricBankVersion(version) {
  return version === ETF_METRICS_V1_0;
}

export {
  ETF_METRICS_V1_0,
  ETF_METRIC_NULL_REASONS,
  ETF_METRIC_RANKING_DIRECTIONS,
  ETF_METRIC_SOURCES,
  ETF_METRIC_UNITS,
} from "./etfMetricBankConstants.js";
