/** Include / exclude label filters over an ETF's stored computed labels, and the labels query param. */
import { TAXONOMY_INDEX, resolveEtfLabelIds } from "../etfLabelDefinitions.js";
import { expandLabelIdsWithDescendants } from "../etfLabelTaxonomy.js";
import { etfQualifiesAsMajorIndex } from "../etfMajorIndexLabel.js";
import { ETF_BOND_SUBTYPE_LABEL_IDS, matchesBondLikeEtf } from "../etfBondLike.js";
import { buildEtfMatchContext } from "./buildEtfMatchContext.js";

/** Excluding a label (key) also excludes these related tags. */
const EXCLUDE_ALSO = [
  ["leveraged", ["inverse"]],
  ["crypto", ["bitcoin", "ethereum", "blockchain"]],
  ["bonds", ETF_BOND_SUBTYPE_LABEL_IDS],
];

const BOND_SUBTYPE_IDS = new Set(ETF_BOND_SUBTYPE_LABEL_IDS);

/**
 * @param {string[]} labelIds
 * @param {string[]} [computedLabels]
 * @param {{ isMajorIndexLike?: boolean } | null | undefined} [catalogEntry]
 */
export function etfHasAllLabels(labelIds, computedLabels, catalogEntry) {
  const resolved = resolveEtfLabelIds(labelIds);
  if (resolved.length === 0) return true;
  const set = new Set(Array.isArray(computedLabels) ? computedLabels : []);
  if (set.size === 0 && !resolved.includes("major-index")) {
    return false;
  }
  return resolved.every((id) => {
    if (id === "major-index") {
      return etfQualifiesAsMajorIndex(computedLabels, catalogEntry);
    }
    const candidates = expandLabelIdsWithDescendants([id], TAXONOMY_INDEX);
    return candidates.some((candidate) => set.has(candidate));
  });
}

/**
 * UI label "Leveraged / Inverse" excludes both leveraged and inverse tags.
 * @param {string[]} labelIds
 * @returns {string[]}
 */
export function expandExcludeLabelIds(labelIds) {
  const resolved = resolveEtfLabelIds(labelIds);
  const set = new Set(expandLabelIdsWithDescendants(resolved, TAXONOMY_INDEX));
  for (const [trigger, related] of EXCLUDE_ALSO) {
    if (!set.has(trigger)) continue;
    for (const id of related) set.add(id);
  }
  return [...set];
}

/** Lazily built (and cached) match context; null without fundamentals. */
function lazyMatchContext(fundamentalsDoc, catalogEntry) {
  let ctx = null;
  return () => {
    if (!ctx && fundamentalsDoc) {
      ctx = buildEtfMatchContext(fundamentalsDoc, catalogEntry);
    }
    return ctx;
  };
}

/**
 * True when the ETF has none of the excluded label ids (empty/missing computedLabels passes).
 * @param {string[]} labelIds
 * @param {string[]} [computedLabels]
 * @param {{ fundamentalsDoc?: object, catalogEntry?: object }} [options]
 */
export function etfHasNoneOfLabels(labelIds, computedLabels, options = {}) {
  const resolved = expandExcludeLabelIds(labelIds);
  if (resolved.length === 0) return true;

  const { fundamentalsDoc, catalogEntry } = options;
  const getCtx = lazyMatchContext(fundamentalsDoc, catalogEntry);

  // Bond-like funds are excluded by their fundamentals even without a stored `bonds` tag.
  if (resolved.includes("bonds") && fundamentalsDoc && matchesBondLikeEtf(getCtx())) {
    return false;
  }

  if (!Array.isArray(computedLabels) || computedLabels.length === 0) {
    return true;
  }
  const set = new Set(computedLabels);

  /** Stale bond-subtype tags (e.g. short-duration on equity) must not exclude. */
  const isStaleBondSubtype = (id) => {
    if (!BOND_SUBTYPE_IDS.has(id) || !fundamentalsDoc) return false;
    const matchCtx = getCtx();
    return Boolean(matchCtx) && !matchesBondLikeEtf(matchCtx) && !set.has("bonds");
  };

  return resolved.every((id) => !set.has(id) || isStaleBondSubtype(id));
}

/**
 * Comma-separated label ids → resolved label ids ([] for empty / non-string input).
 * @param {string} raw
 * @returns {string[]}
 */
export function parseLabelsParam(raw) {
  if (!raw || typeof raw !== "string") return [];
  return resolveEtfLabelIds(raw.split(",").map((x) => x.trim()));
}

/**
 * @param {string} raw
 * @returns {string[]}
 */
export function parseExcludeLabelsParam(raw) {
  return parseLabelsParam(raw);
}
