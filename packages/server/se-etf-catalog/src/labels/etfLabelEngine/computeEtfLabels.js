/** Compute an ETF's label ids (with taxonomy ancestors) from its fundamentals and catalog row. */
import { ETF_LABEL_DEFINITIONS, TAXONOMY_INDEX } from "../etfLabelDefinitions.js";
import { addAncestorClosure } from "../etfLabelTaxonomy.js";
import { etfQualifiesAsMajorIndex } from "../etfMajorIndexLabel.js";
import { matchesBondLikeEtf } from "../etfBondLike.js";
import { buildEtfMatchContext } from "./buildEtfMatchContext.js";
import { evaluateMatchRule } from "./evaluateMatchRule.js";

/**
 * Category labels never match directly; others match when any rule matches.
 * @param {import('../etfLabelDefinitions.js').EtfLabelDefinition} label
 * @param {Record<string, unknown>} ctx
 */
export function labelMatchesContext(label, ctx) {
  if (label?.kind === "category") return false;
  if (!label?.matchRules?.length) return false;
  return label.matchRules.some((rule) => evaluateMatchRule(rule, ctx));
}

/**
 * Rule matches, then bond-like → `bonds` (and never `clean-energy`), then major-index qualification.
 * @param {object} [fundamentalsDoc]
 * @param {object} [catalogEntry]
 * @returns {string[]}
 */
export function computeEtfLabels(fundamentalsDoc, catalogEntry) {
  const ctx = buildEtfMatchContext(fundamentalsDoc, catalogEntry);
  const bondLike = matchesBondLikeEtf(ctx);
  const matched = [];
  for (const label of ETF_LABEL_DEFINITIONS) {
    if (label.kind === "category") continue;
    if (label.id === "clean-energy" && bondLike) continue;
    if (labelMatchesContext(label, ctx)) {
      matched.push(label.id);
    }
  }
  if (bondLike && !matched.includes("bonds")) {
    matched.push("bonds");
  }
  if (!matched.includes("major-index") && etfQualifiesAsMajorIndex(matched, catalogEntry, ctx)) {
    matched.push("major-index");
  }
  return addAncestorClosure(matched, TAXONOMY_INDEX);
}
