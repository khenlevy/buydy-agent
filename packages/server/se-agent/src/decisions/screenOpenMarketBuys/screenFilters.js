// Row filters for the open-market screen: OTC listings, the wide continuous net, and the strict preopen preset.
import { BUY_QUALITY_CASH_IDS, MIN_DCF_UPSIDE } from "../buyQualityBar.js";
import { classifyHeatmapCompany } from "../screenTriage.js";
import { finiteReading } from "../../shared/numbers.js";
import { isOtcSymbolOrVenue } from "../../shared/otcListing.js";
import { upperText } from "../../shared/text.js";

/** Wide continuous walk: stored upside at or above this still passes. The buy bar stays higher. */
export const WIDE_MIN_UPSIDE = 0.25;
/** Opening-market preset: DCF upside at or above this, and only the top few names. */
export const PREOPEN_MIN_UPSIDE = 1;

function storedUpside(company) {
  return finiteReading(company?.raw?.ValuationDCF_Upside);
}

function hasNonPositiveCash(company) {
  return BUY_QUALITY_CASH_IDS.some((id) => {
    const value = finiteReading(company?.raw?.[id]);
    return value != null && value <= 0;
  });
}

/**
 * Wider than the buy bar. Ready and unreadable names pass. A stored upside miss
 * still passes when quality is HIGH, cash is not negative, and upside is at least
 * {@link WIDE_MIN_UPSIDE}. Negative cash and non-HIGH quality stay out.
 *
 * @param {object} company
 */
export function passesWideContinuous(company) {
  const triage = classifyHeatmapCompany(company);
  if (!triage) return false;
  if (triage.bucket === "ready" || triage.bucket === "unreadable") return true;
  if (triage.field !== "ValuationDCF_Upside") return false;
  const upside = storedUpside(company);
  if (upside == null || upside < WIDE_MIN_UPSIDE) return false;
  return !hasNonPositiveCash(company);
}

/**
 * Strict opening-market preset. The name must already clear the buy bar, and
 * the stored DCF upside must clear {@link PREOPEN_MIN_UPSIDE}.
 *
 * @param {object} company
 */
export function passesPreopenShortlist(company) {
  const triage = classifyHeatmapCompany(company);
  if (!triage || triage.bucket !== "ready") return false;
  const upside = storedUpside(company);
  return upside != null && upside >= PREOPEN_MIN_UPSIDE && upside >= MIN_DCF_UPSIDE;
}

/** Pink-sheet / OTC venue, or a five-letter US ticker ending F or Y. */
export function isOtcListing(company) {
  const symbol = upperText(company?.symbol);
  const exchange = upperText(company?.exchange || company?.listingExchange || company?.Exchange);
  return isOtcSymbolOrVenue(symbol, exchange);
}
