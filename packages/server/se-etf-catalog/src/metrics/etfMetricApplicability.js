import { buildEtfMatchContext } from "../labels/etfLabelEngine.js";
import { matchesBondLikeEtf } from "../labels/etfBondLike.js";
import { matchesLeveragedOrInverse } from "../labels/etfLeveragedLabel.js";
import { matchesOptionsBasedEtf } from "../labels/etfOptionsLabel.js";
import { ETF_APPLICABILITY } from "./etfCanonicalMetrics.js";

const COMMODITY_PATTERN =
  /\bgold\b|\bsilver\b|\boil\b|\bcommodit|\bcopper\b|\bnatural gas\b|\bphysical\b|\bmetal\b/i;

const CURRENCY_PATTERN = /\bcurrency\b|\bforex\b|\bfx\b|\bdollar\b|\beuro\b|\byen\b/i;

/**
 * @param {object} ctx from buildEtfMatchContext
 */
export function isBondLikeEtf(ctx) {
  return matchesBondLikeEtf(ctx);
}

/**
 * @param {object} ctx
 */
export function isEquityLikeEtf(ctx) {
  if (isBondLikeEtf(ctx)) return false;
  if (isCommodityLikeEtf(ctx)) return false;
  if (isCurrencyLikeEtf(ctx)) return false;

  const stockUs = ctx?.etfStockUsNetAssets;
  const stockNonUs = ctx?.etfStockNonUsNetAssets;
  const bond = ctx?.etfBondNetAssets;

  if (Number.isFinite(stockUs) && stockUs >= 50) return true;
  if (Number.isFinite(stockNonUs) && stockNonUs >= 50) return true;
  if (Number.isFinite(stockUs) && Number.isFinite(stockNonUs) && stockUs + stockNonUs >= 50) {
    return true;
  }
  if (Number.isFinite(bond) && bond >= 50) return false;

  const cat = String(ctx?.etfCategory || "").toLowerCase();
  if (cat.includes("equity") || cat.includes("stock")) return true;
  if (cat.includes("sector") || cat.includes("thematic")) return true;

  return !isBondLikeEtf(ctx) && !isCommodityLikeEtf(ctx) && !isCurrencyLikeEtf(ctx);
}

/**
 * @param {object} ctx
 */
export function isCommodityLikeEtf(ctx) {
  const cat = String(ctx?.etfCategory || "").toLowerCase();
  const name = String(ctx?.name || ctx?.etfCompanyName || "");
  const index = String(ctx?.etfIndexName || "");
  return (
    cat.includes("commodit") ||
    cat.includes("precious metal") ||
    COMMODITY_PATTERN.test(name) ||
    COMMODITY_PATTERN.test(index)
  );
}

/**
 * @param {object} ctx
 */
export function isCurrencyLikeEtf(ctx) {
  const cat = String(ctx?.etfCategory || "").toLowerCase();
  const name = String(ctx?.name || ctx?.etfCompanyName || "");
  return cat.includes("currency") || CURRENCY_PATTERN.test(name);
}

/**
 * @param {object} ctx
 */
export function hasNonComparableTurnoverStructure(ctx) {
  return (
    matchesLeveragedOrInverse(ctx) ||
    matchesOptionsBasedEtf(ctx) ||
    isCommodityLikeEtf(ctx) ||
    isCurrencyLikeEtf(ctx)
  );
}

/**
 * @param {object} fundamentalsDoc
 * @param {object} [catalogEntry]
 */
export function buildEtfApplicabilityContext(fundamentalsDoc, catalogEntry) {
  return buildEtfMatchContext(fundamentalsDoc, catalogEntry);
}

/**
 * @param {string} applicability
 * @param {object} ctx
 * @returns {boolean}
 */
export function isMetricApplicable(applicability, ctx) {
  switch (applicability) {
    case ETF_APPLICABILITY.ALL:
    case ETF_APPLICABILITY.TRADABLE:
    case ETF_APPLICABILITY.HOLDINGS:
      return true;
    case ETF_APPLICABILITY.EQUITY:
      return isEquityLikeEtf(ctx);
    case ETF_APPLICABILITY.BOND:
      return isBondLikeEtf(ctx);
    case ETF_APPLICABILITY.BENCHMARK_RELATIVE:
      return Boolean(ctx?.etfIndexName);
    default:
      return true;
  }
}
