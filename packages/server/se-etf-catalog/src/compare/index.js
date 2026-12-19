/**
 * ETF side-by-side compare: metric slice, peer-group anchors, params, assembly.
 * Browser-safe (no Mongo, no logger): `@buydy/se-etf-catalog/compare`.
 */
export {
  ETF_COMPARE_METRIC_GROUPS,
  ETF_COMPARE_DEFAULT_METRIC_IDS,
  ETF_COMPARE_PRESETS,
  ETF_COMPARE_MAX_METRICS,
  resolveEtfCompareValueFormat,
  buildEtfCompareMetricDef,
  buildEtfCompareMetricCatalog,
  isEtfCompareMetricId,
} from "./etfCompareMetrics.js";
export {
  ETF_COMPARE_ANCHORS,
  ETF_COMPARE_DEFAULT_ANCHOR,
  ETF_COMPARE_ANCHOR_OPTIONS,
  ETF_COMPARE_ANCHOR_NULL_REASONS,
  ETF_COMPARE_SECTOR_MIN_WEIGHT,
  isBroadSectorLabel,
  normalizeEtfCompareAnchor,
  sectorWeightMetricIdForLabel,
  sectorWeightMetricIdsForLabels,
  sectorWeightBankMetricIdsForLabels,
  buildEtfCompareAnchorInputs,
  resolveEtfCompareAnchors,
} from "./etfCompareAnchors.js";
export {
  ETF_COMPARE_MAX_ETFS,
  ETF_COMPARE_SEARCH_LIMIT,
  ETF_COMPARE_UNIVERSE,
  normalizeEtfCompareSymbol,
  etfCompareTicker,
  parseEtfCompareSymbols,
  parseEtfCompareMetricIds,
  parseEtfCompareParams,
  parseEtfCompareSearchQuery,
} from "./etfCompareParams.js";
export {
  ETF_COMPARE_AUM_METRIC_ID,
  ETF_COMPARE_SEARCH_NAME_MIN_LENGTH,
  rankEtfCompareSearchResults,
} from "./etfCompareSearch.js";
export { ETF_COMPARE_NO_DATA, assembleEtfCompare } from "./assembleEtfCompare.js";
