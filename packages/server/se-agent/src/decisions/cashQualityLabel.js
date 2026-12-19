import { STOCK_HEATMAP_EX_US_BANKS_INDUSTRIES } from "@buydy/iso-business-types";
import { finiteReading } from "../shared/numbers.js";

/** Stored cash-quality object. A missing object is filled from the three stored ratios. */
function storedCashQuality(company) {
  const cash = company?.cashQuality || company?.metrics?.cashQuality;
  if (!cash || typeof cash !== "object" || Array.isArray(cash)) return null;
  const quality = String(cash.quality || "").trim();
  return quality ? { ...cash, quality: quality.toUpperCase() } : { ...cash };
}

/**
 * Same label as `classifyCashQuality` when the metrics job has not stored the object.
 * Banks omit FCF conversion. A missing ratio stays N/A. A non-positive ratio is LOW.
 *
 * @param {object} company
 * @param {Record<string, number>} signs
 */
export function cashQualityFromReadings(company, signs = {}) {
  const stored = storedCashQuality(company);
  if (stored) return stored;
  const industry = String(company?.industry || "").trim();
  const bank = STOCK_HEATMAP_EX_US_BANKS_INDUSTRIES.includes(industry);
  const cashRoe = finiteReading(signs.CashROECurrent);
  const cfoToNetIncome = finiteReading(signs.CfoToNetIncomeCurrent);
  const fcfConversion = bank ? null : finiteReading(signs.FCFConversionCurrent);
  const ratios = [cashRoe, cfoToNetIncome, fcfConversion];
  const present = ratios.filter((value) => value != null);
  if (!present.length) return null;
  let quality = "N/A";
  let reasonCode = "MISSING_DATA";
  if (present.some((value) => value <= 0)) {
    quality = "LOW";
    reasonCode = "NON_POSITIVE_RATIO";
  } else if (ratios.every((value) => value != null && value > 0)) {
    quality = "HIGH";
    reasonCode = null;
  }
  return { cashRoe, cfoToNetIncome, fcfConversion, quality, reasonCode };
}
