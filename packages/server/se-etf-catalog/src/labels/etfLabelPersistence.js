import {
  etfMarketForExchange,
  etfMarketForSymbol,
  toMarketLabelIds,
  toTaxonomyLabelId,
} from "../etfMarkets.js";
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
    isMajorIndexLike: computedLabels.map(toTaxonomyLabelId).includes("major-index"),
    updatedAt: now,
  };
}

/**
 * Labels carry the market's prefix ("ca:bonds"), so each market is its own peer group.
 *
 * @param {object} fundamentalsDoc
 * @param {object} [catalogEntry]
 */
export function classifyEtfFundamentals(fundamentalsDoc, catalogEntry) {
  const market =
    etfMarketForExchange(catalogEntry?.listingExchange) ||
    etfMarketForSymbol(catalogEntry?.symbol || fundamentalsDoc?.symbol);
  const computedLabels = toMarketLabelIds(market, computeEtfLabels(fundamentalsDoc, catalogEntry));
  const patch = buildComputedLabelsDocumentPatch(computedLabels);
  return {
    computedLabels,
    ...patch,
    catalogFlags: buildCatalogLabelFlagsPatch(computedLabels, patch.updatedAt),
  };
}
