import { checkResult } from "./entryDefaults.js";
import { finiteReading } from "../shared/numbers.js";

/**
 * Compare the open journal thesis to the current DCF on the metrics document.
 * No prior thesis allows the buy. Quality N/A or negative DCF upside invalidates it.
 *
 * @param {{
 *   thesis?: { payload?: { dcfQuality?: string, upsidePct?: number }, dcfQuality?: string, upsidePct?: number }|null,
 *   currentDcf?: { quality?: string|null, upsidePct?: number|null }|null,
 * }} input
 */
export function evaluateThesisDelta(input = {}) {
  const thesis = input.thesis;
  if (!thesis) {
    return checkResult([], { status: "no_prior_thesis" });
  }

  const storedQuality = String(thesis.payload?.dcfQuality || thesis.dcfQuality || "").toUpperCase();
  const storedUpside = finiteReading(thesis.payload?.upsidePct ?? thesis.upsidePct);
  const quality = String(input.currentDcf?.quality || "").toUpperCase();
  const currentUpside = finiteReading(input.currentDcf?.upsidePct);
  const reasons = [];

  if (quality === "N/A") reasons.push("thesis_invalidated");
  if (storedUpside != null && storedUpside >= 0 && currentUpside != null && currentUpside < 0) {
    reasons.push("thesis_invalidated");
  }

  return checkResult([...new Set(reasons)], {
    storedQuality: storedQuality || null,
    storedUpside,
    currentQuality: quality || null,
    currentUpside,
  });
}
