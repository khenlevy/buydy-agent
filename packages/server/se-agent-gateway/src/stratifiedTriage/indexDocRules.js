// Index-doc rules: admission to the queue, exchange match, and rank-then-symbol order.
import { finiteNum } from "../evaluateGoal.js";
import { symbolOf } from "./rowReaders.js";

export const STOCK_ARCHETYPES = Object.freeze([
  "CONTAGION_PLUNGE",
  "POST_BEAT_PULLBACK",
  "DEEP_VALUE_COMPOUNDER",
]);
export const ETF_ARCHETYPE = "BUYBACK_ETF_DISLOCATION";

export function isEtfDoc(doc) {
  return doc?.assetType === "ETF" || doc?.archetype === ETF_ARCHETYPE;
}

function isPercentileGap(check) {
  const text = String(check || "");
  return text.startsWith("sector:") || text.startsWith("industry:");
}

/**
 * A stock is admitted when the buy bar already clears, or when the only hole
 * is one sector or industry percentile. A stored failure, including an earnings
 * miss, is not that hole. A buyback ETF is admitted only when the bar is true.
 *
 * @param {object} doc
 */
export function indexDocAdmitted(doc) {
  if (isEtfDoc(doc)) return doc?.buyBarEligible === true && doc?.archetype === ETF_ARCHETYPE;
  if (doc?.buyBarEligible === true) return true;
  const failed = Array.isArray(doc?.failedChecks) ? doc.failedChecks : [];
  const pending = Array.isArray(doc?.pendingChecks) ? doc.pendingChecks : [];
  if (failed.length > 0) return false;
  return pending.length === 1 && isPercentileGap(pending[0]);
}

/** Exchange field, or the symbol suffix, equals `exchange`. No exchange matches all. */
export function exchangeMatches(doc, exchange) {
  if (!exchange) return true;
  const want = String(exchange).toUpperCase();
  if (String(doc?.exchange || "").toUpperCase() === want) return true;
  const suffix = symbolOf(doc).split(".").pop();
  return suffix === want;
}

/** Higher `rankScore` first, missing scores last, then symbol A-Z. */
export function byRankThenSymbol(a, b) {
  const right = finiteNum(b?.rankScore);
  const left = finiteNum(a?.rankScore);
  if (right == null && left == null) return symbolOf(a).localeCompare(symbolOf(b));
  if (right == null) return -1;
  if (left == null) return 1;
  return right - left || symbolOf(a).localeCompare(symbolOf(b));
}
