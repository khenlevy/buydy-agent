/**
 * Browser-safe ETF catalog exports (labels, filters, URL parsing).
 * Does not import Mongo sync or @buydy/se-logger — use the main entry on the server.
 */

export {
  ETF_LABEL_DEFINITIONS,
  ETF_LABEL_QUICK_VIEWS,
  ETF_LABEL_TAXONOMY_VERSION,
  getAllEtfLabels,
  getComputedEtfLabels,
  getEtfLabelById,
  resolveEtfLabelIds,
  resolveLabelsToColumns,
  resolveLabelDisplayNames,
  buildEtfMatchContext,
  computeEtfLabels,
  evaluateMatchRule,
  labelMatchesContext,
  getLabelTaxonomy,
  getLabelTaxonomyWithCounts,
  etfHasAllLabels,
  etfHasNoneOfLabels,
  parseLabelsParam,
  parseExcludeLabelsParam,
} from "./labels/etfLabelEngine.js";

export {
  etfQualifiesAsMajorIndex,
  MAJOR_INDEX_PROXY_LABEL_IDS,
  matchesMajorIndexLike,
} from "./labels/etfMajorIndexLabel.js";
