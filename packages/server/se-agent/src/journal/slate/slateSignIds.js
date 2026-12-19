import { BUY_QUALITY_CASH_IDS } from "../../decisions/buyQualityBar.js";
import { BRIEFING_IDS } from "../../research/researchCase.js";

/**
 * Metric ids every stock slate row keeps whenever the reading exists: the briefing, the buy
 * bar, and the quality and value ids the seat decisions read. Every row keeps the same ids,
 * so a duel only names a reading missing when it is missing, not when the other row's cap
 * cut it. Prod 2026-12-16: an alphabetical top-40 left 036570.KO without its stored
 * DividendYieldCurrent, EBITDAGrowth1Y and EBITMarginCurrent while 5UM.F kept them.
 */
export const STOCK_SIGN_IDS = Object.freeze([
  ...new Set([
    ...BRIEFING_IDS,
    ...BUY_QUALITY_CASH_IDS,
    "EvToEbitdaCurrent",
    "FCFYieldCurrent",
    "InterestCoverageCurrent",
    "EBITMarginCurrent",
    "GrossMarginCurrent",
    "ROECurrent",
    "FCFMarginCurrent",
    "EBITDAGrowth1Y",
    "DividendYieldCurrent",
    "DistanceFrom1YLow",
  ]),
]);

const LAYER = /^(universe|sector|industry):/;

/** A raw or peer-rank key of one of {@link STOCK_SIGN_IDS}. */
export function isStockSignKey(key) {
  const text = String(key || "");
  if (text === "lynchUpside") return true;
  return STOCK_SIGN_IDS.includes(text.replace(LAYER, ""));
}
