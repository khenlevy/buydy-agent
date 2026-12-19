import { isBuybackEtf } from "@buydy/se-etf-catalog";
import { readCashQuality } from "./cashQualityReading.js";
import { isBrazilianReceiptSymbol, isLondonInternationalBoardSymbol } from "./londonIob.js";

const PERCENTILE_IDS = [
  "LoserDislocationScore",
  "PriceChange6M",
  "FCFYieldCurrent",
  "MultipleCompression1Y",
  "NetDebtToEBITDACurrent",
];

function finite(value) {
  if (value == null || typeof value === "boolean") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function storedQuality(row) {
  const raw = row?.dcfQuality ?? row?.metrics?.valuationDCF?.quality ?? null;
  if (raw == null || raw === "") return null;
  return String(raw).toUpperCase();
}

function storedNumber(row, id) {
  return finite(row?.raw?.[id] ?? row?.signs?.[id] ?? row?.metrics?.[id] ?? row?.[id]);
}

function percentilePresent(row, id) {
  const levels = ["industry", "sector"];
  for (const level of levels) {
    const value =
      row?.percentiles?.[level]?.[id] ?? row?.metrics?.percentiles?.[level]?.[id] ?? null;
    if (finite(value) != null) return true;
  }
  return false;
}

/**
 * Decide whether a stock may open a model case.
 * A stored failure is REJECTED. More than one missing buy-bar reading, or a missing
 * raw buy-bar field, stays out and is not rejected.
 *
 * @param {object} row
 */
export function buyBarPreGate(row = {}, now = new Date()) {
  const symbol = String(row.symbol || "").toUpperCase();
  if (isLondonInternationalBoardSymbol(symbol)) {
    return { symbol, admit: false, status: null, reason: "LONDON_IOB_UNLISTED" };
  }
  if (isBrazilianReceiptSymbol(symbol)) {
    return { symbol, admit: false, status: null, reason: "BRAZIL_RECEIPT_UNLISTED" };
  }
  const cooldownUntil = row.cooldownUntil || row.postSaleCooldownUntil;
  const clock = now instanceof Date ? now : new Date(now);
  if (cooldownUntil && new Date(cooldownUntil).getTime() > clock.getTime()) {
    return { symbol, admit: false, status: null, reason: "POST_SALE_COOLDOWN" };
  }
  if (row.type === "etf" || row.etfLabel || row.label) {
    const label = row.etfLabel || row.label;
    return isBuybackEtf(label)
      ? { symbol, admit: true, status: null, reason: null }
      : { symbol, admit: false, status: null, reason: null };
  }

  const quality = storedQuality(row);
  if (quality && quality !== "HIGH") {
    return { symbol, admit: false, status: "REJECTED", reason: "DCF_QUALITY_NOT_HIGH" };
  }
  const upside = storedNumber(row, "ValuationDCF_Upside") ?? finite(row.upsidePct);
  if (upside != null && upside < 0.5) {
    return { symbol, admit: false, status: "REJECTED", reason: "DCF_UPSIDE_BELOW_50PCT" };
  }
  const { quality: cashQuality, ratios: cashValues } = readCashQuality(
    row,
    (id) => storedNumber(row, id),
    finite,
    clock
  );
  if (cashQuality === "LOW" || cashValues.some((value) => value != null && value <= 0)) {
    return { symbol, admit: false, status: "REJECTED", reason: "CASH_QUALITY_LOW" };
  }
  if (cashQuality !== "HIGH" || cashValues.some((value) => value == null || value <= 0)) {
    return { symbol, admit: false, status: null, reason: null };
  }

  let missingRaw = 0;
  if (!quality) missingRaw += 1;
  if (upside == null) missingRaw += 1;
  if (missingRaw > 0) {
    return { symbol, admit: false, status: null, reason: null };
  }

  let missingPercentile = 0;
  for (const id of PERCENTILE_IDS) {
    if (!percentilePresent(row, id)) missingPercentile += 1;
  }
  const filingGap = row.filingUnread === true ? 1 : 0;
  if (missingPercentile + filingGap > 1) {
    return { symbol, admit: false, status: null, reason: null };
  }
  return { symbol, admit: true, status: null, reason: null };
}
