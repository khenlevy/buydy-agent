import { matchesPreferredSecuritiesEtf } from "./etfPreferredLike.js";

/** Bond subtype labels expanded when excluding asset-class "bonds". */
export const ETF_BOND_SUBTYPE_LABEL_IDS = Object.freeze([
  "corporate-bond",
  "high-yield",
  "government",
  "inflation-protected",
  "em-bonds",
  "global-bond",
  "tips",
  "short-duration",
  "intermediate-bonds",
  "aggregate-bonds",
  "municipal-bonds",
  "short-term-bonds",
  "long-term-bonds",
  "convertible-bonds",
  "bank-loans",
  "floating-rate",
  "clo",
]);

/** Bond fund names/indices — avoid broad "fixed income" (includes preferred & multi-asset). */
const BOND_NAME_PATTERN =
  /\bbonds?\b|treasury|ibonds|bulletshares|municipal bond|high yield bond|aggregate bond|tips\b/i;

/**
 * Heuristic bond classifier for EODHD ETF profiles (including target-maturity funds).
 * @param {Record<string, unknown>} ctx from buildEtfMatchContext
 */
export function matchesBondLikeEtf(ctx) {
  if (matchesPreferredSecuritiesEtf(ctx)) {
    return false;
  }

  const cat = String(ctx?.etfCategory || "").toLowerCase();
  const name = String(ctx?.name || ctx?.etfCompanyName || "");
  const index = String(ctx?.etfIndexName || "");

  if (cat.includes("bond")) return true;
  if (cat === "target maturity") return true;
  if (BOND_NAME_PATTERN.test(name)) return true;
  if (BOND_NAME_PATTERN.test(index)) return true;

  const bondNet = ctx?.etfBondNetAssets;
  if (Number.isFinite(bondNet) && bondNet >= 50) return true;

  return false;
}
