import { BUY_QUALITY_CASH_IDS, inspectBuyQualityBar } from "./buyQualityBar.js";
import { isCashStatementStale, isWithheldStaleReading } from "../research/readingFreshness.js";
import { newsShockGateRequired } from "../research/plungeRegime.js";
import { finiteReading } from "../shared/numbers.js";

/**
 * Whether a BUY_CASE may close qualified.
 * A 72h price-linked withhold (or an >18m stale statement) refuses the buy and files no ticket.
 * Any other bar miss refuses the buy and returns the row the queue already understands.
 *
 * @param {string} symbol
 * @param {object} [findings]
 */
export function buyCaseGate(symbol, findings = {}, now = new Date()) {
  const withheld =
    isWithheldStaleReading(findings?.dcf, "dcf", now) ||
    isWithheldStaleReading(findings?.ValuationDCF_Upside, "ValuationDCF_Upside", now);
  if (withheld) return { refuse: true, withheld: true, row: null };
  if (isCashStatementStale(findings?.cashQuality, now)) {
    return { refuse: true, withheld: true, row: null };
  }
  const signs = {};
  const upside = finiteReading(findings?.dcf?.value ?? findings?.ValuationDCF_Upside?.value);
  if (upside != null) signs.ValuationDCF_Upside = upside;
  for (const id of BUY_QUALITY_CASH_IDS) {
    const value = finiteReading(findings?.[id]?.value);
    if (value != null) signs[id] = value;
  }
  const row = {
    symbol: String(symbol || "")
      .trim()
      .toUpperCase(),
    type: findings?.etf ? "etf" : "stock",
    dcfQuality: findings?.dcf?.quality || "",
    dcfReason: findings?.dcf?.reason || null,
    upsidePct: upside,
    etfLabel: findings?.etf?.label || null,
    signs,
    cashQuality: findings?.cashQuality || null,
  };
  const check = inspectBuyQualityBar(row);
  if (!check.clears) return { refuse: true, withheld: false, row };
  if (newsShockGateRequired(findings)) {
    return { refuse: true, withheld: false, newsShock: true, row };
  }
  return { refuse: false, withheld: false, row };
}
