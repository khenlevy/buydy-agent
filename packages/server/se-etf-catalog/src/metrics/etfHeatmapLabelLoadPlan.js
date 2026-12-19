import { ETF_LABEL_DEFINITIONS } from "../labels/etfLabelDefinitions.js";
import { getEtfLabelById } from "../labels/etfLabelEngine.js";
import { ETF_HEATMAP_DEFAULT_LABEL_IDS } from "./etfHeatmapMetrics.js";

/** Default chunk size for background heatmap label fetches after priority + featured. */
export const ETF_HEATMAP_BACKGROUND_BATCH_SIZE = 40;

/**
 * @typedef {object} EtfHeatmapLabelRef
 * @property {string} id
 * @property {string} displayName
 */

/**
 * @typedef {object} EtfHeatmapLabelBatch
 * @property {string} id
 * @property {string[]} labelIds
 * @property {EtfHeatmapLabelRef[]} labels
 */

/**
 * @typedef {object} EtfHeatmapLabelLoadPlan
 * @property {string[]} priorityLabelIds
 * @property {EtfHeatmapLabelRef[]} priorityLabels
 * @property {EtfHeatmapLabelBatch[]} batches
 * @property {string[]} orderedLabelIds
 * @property {number} totalCatalogCount
 * @property {number} backgroundBatchCount
 */

/**
 * @param {string} id
 * @returns {EtfHeatmapLabelRef}
 */
function toLabelRef(id) {
  const def = getEtfLabelById(id);
  return { id, displayName: def?.displayName ?? id };
}

/**
 * Progressive ETF heatmap label loading plan:
 * 1. Priority — default 6 (fast first paint)
 * 2. Featured — remaining featured labels by popularity
 * 3. Catalog chunks — remaining labels in fixed-size batches
 *
 * @param {{ backgroundBatchSize?: number }} [options]
 * @returns {EtfHeatmapLabelLoadPlan}
 */
export function buildEtfHeatmapLabelLoadPlan(options = {}) {
  const batchSize = options.backgroundBatchSize ?? ETF_HEATMAP_BACKGROUND_BATCH_SIZE;
  const prioritySet = new Set(ETF_HEATMAP_DEFAULT_LABEL_IDS);

  const byPopularity = [...ETF_LABEL_DEFINITIONS].sort(
    (a, b) =>
      (b.popularity ?? 0) - (a.popularity ?? 0) || a.displayName.localeCompare(b.displayName)
  );

  const featuredRest = byPopularity.filter((label) => label.featured && !prioritySet.has(label.id));
  const remaining = byPopularity.filter((label) => !prioritySet.has(label.id) && !label.featured);

  /** @type {EtfHeatmapLabelBatch[]} */
  const batches = [];

  if (featuredRest.length > 0) {
    batches.push({
      id: "featured",
      labelIds: featuredRest.map((label) => label.id),
      labels: featuredRest.map((label) => ({ id: label.id, displayName: label.displayName })),
    });
  }

  for (let offset = 0; offset < remaining.length; offset += batchSize) {
    const slice = remaining.slice(offset, offset + batchSize);
    batches.push({
      id: `catalog-${Math.floor(offset / batchSize) + 1}`,
      labelIds: slice.map((label) => label.id),
      labels: slice.map((label) => ({ id: label.id, displayName: label.displayName })),
    });
  }

  const priorityLabels = ETF_HEATMAP_DEFAULT_LABEL_IDS.map(toLabelRef);
  const orderedLabelIds = [
    ...ETF_HEATMAP_DEFAULT_LABEL_IDS,
    ...batches.flatMap((batch) => batch.labelIds),
  ];

  return {
    priorityLabelIds: [...ETF_HEATMAP_DEFAULT_LABEL_IDS],
    priorityLabels,
    batches,
    orderedLabelIds,
    totalCatalogCount: ETF_LABEL_DEFINITIONS.length,
    backgroundBatchCount: batches.length,
  };
}

/**
 * Load plan when the user filters to specific label row groups (heatmap label filter).
 *
 * @param {string[]} labelIds
 * @param {{ backgroundBatchSize?: number }} [options]
 * @returns {EtfHeatmapLabelLoadPlan}
 */
export function buildFilteredLabelLoadPlan(labelIds, options = {}) {
  const batchSize = options.backgroundBatchSize ?? ETF_HEATMAP_BACKGROUND_BATCH_SIZE;
  const unique = [...new Set((labelIds ?? []).filter(Boolean))];
  if (unique.length === 0) {
    return buildEtfHeatmapLabelLoadPlan(options);
  }

  const priorityCount = Math.min(ETF_HEATMAP_DEFAULT_LABEL_IDS.length, unique.length);
  const priorityLabelIds = unique.slice(0, priorityCount);
  const rest = unique.slice(priorityCount);

  /** @type {EtfHeatmapLabelBatch[]} */
  const batches = [];
  for (let offset = 0; offset < rest.length; offset += batchSize) {
    const slice = rest.slice(offset, offset + batchSize);
    batches.push({
      id: `filter-${Math.floor(offset / batchSize) + 1}`,
      labelIds: slice,
      labels: slice.map(toLabelRef),
    });
  }

  return {
    priorityLabelIds,
    priorityLabels: priorityLabelIds.map(toLabelRef),
    batches,
    orderedLabelIds: unique,
    totalCatalogCount: unique.length,
    backgroundBatchCount: batches.length,
  };
}
