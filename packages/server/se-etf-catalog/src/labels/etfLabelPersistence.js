import { computeEtfLabels } from "./etfLabelEngine.js";
import { ETF_LABEL_TAXONOMY_VERSION } from "./etfLabelTaxonomy.js";

/**
 * Shared Mongo patch shapes for computedLabels — keep sync + relabel scripts aligned.
 */

/**
 * @param {string[]} computedLabels
 * @param {Date} [now]
 */
export function buildComputedLabelsDocumentPatch(computedLabels, now = new Date()) {
  return {
    computedLabels,
    labeledAt: now,
    labelTaxonomyVersion: ETF_LABEL_TAXONOMY_VERSION,
    updatedAt: now,
  };
}

/**
 * @param {string[]} computedLabels
 * @param {Date} [now]
 */
export function buildCatalogLabelFlagsPatch(computedLabels, now = new Date()) {
  return {
    isMajorIndexLike: computedLabels.includes("major-index"),
    updatedAt: now,
  };
}

/**
 * @param {object} fundamentalsDoc
 * @param {object} [catalogEntry]
 */
export function classifyEtfFundamentals(fundamentalsDoc, catalogEntry) {
  const computedLabels = computeEtfLabels(fundamentalsDoc, catalogEntry);
  const patch = buildComputedLabelsDocumentPatch(computedLabels);
  return {
    computedLabels,
    ...patch,
    catalogFlags: buildCatalogLabelFlagsPatch(computedLabels, patch.updatedAt),
  };
}
