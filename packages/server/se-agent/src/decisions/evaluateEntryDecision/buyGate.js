// The single buy permission: stored buy-quality bar plus book reasons and an active sale cooldown.
import { clearsBuyQualityBar } from "../buyQualityBar.js";
import { cashQualityFromReadings } from "../cashQualityLabel.js";
import { unconvertedValuation } from "../portfolio/valuationCurrency.js";

function cooldownActive(input, candidate, now) {
  const cooldownUntil =
    input.saleCooldown?.cooldownUntil || candidate.cooldownUntil || candidate.postSaleCooldownUntil;
  return Boolean(cooldownUntil) && new Date(cooldownUntil).getTime() > now.getTime();
}

/** Candidate (deep dive or opportunity row) -> the row shape the buy-quality bar reads. */
function barRow(candidate) {
  const dcf = candidate?.metrics?.valuationDCF || candidate?.models?.dcf || {};
  const signs = candidate.metrics || candidate.signs || {};
  return {
    type: candidate.type,
    etfLabel: candidate.etfLabel || candidate.label,
    dcfQuality: dcf.quality || candidate.dcfQuality,
    upsidePct: dcf.upsidePct ?? candidate.upsidePct,
    signs,
    cashQuality:
      candidate.metrics?.cashQuality ||
      candidate.cashQuality ||
      cashQualityFromReadings(
        {
          industry: candidate.industry || candidate.company?.industry,
          metrics: candidate.metrics,
        },
        signs
      ),
  };
}

/**
 * The only buy permission. False unless the stored bar passes and no book reason is set.
 * The model cannot replace this boolean.
 *
 * @param {{ candidate?: object, reasons?: string[] }} input
 */
export function buyGate(input = {}) {
  const reasons = Array.isArray(input.reasons) ? [...input.reasons] : [];
  const candidate = input.candidate || {};
  const now = input.now instanceof Date ? input.now : new Date();
  if (cooldownActive(input, candidate, now)) reasons.push("POST_SALE_COOLDOWN");
  if (!clearsBuyQualityBar(barRow(candidate))) reasons.push("buy_bar");
  if (unconvertedValuation(candidate)) reasons.push("dcf_currency_unconverted");
  return { allowed: reasons.length === 0, reasons: [...new Set(reasons)] };
}
