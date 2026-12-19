import { STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER } from "@buydy/iso-business-types";
import { BUY_QUALITY_CASH_IDS } from "./buyQualityBar.js";
import { finiteReading } from "../shared/numbers.js";

const MIN_DCF_UPSIDE = STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER.value;

/** Metrics the walk screen must fetch so a stored failure is visible before a deep dive. */
export const WALK_SCREEN_BAR_METRICS = Object.freeze([
  "ValuationDCF_Upside",
  ...BUY_QUALITY_CASH_IDS,
]);

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function storedNumber(company, id) {
  return finiteReading(company?.raw?.[id]);
}

function storedQuality(company) {
  const raw = company?.dcfQuality ?? company?.metrics?.valuationDCF?.quality ?? null;
  if (raw == null || raw === "") return null;
  return String(raw).toUpperCase();
}

/**
 * One heatmap row against the stored buy bar.
 * Ready can be deep-dived. Already out is a stored failure. Unreadable is a missing field.
 *
 * @param {object} company
 * @returns {{ symbol: string, bucket: "ready"|"out"|"unreadable", field: string|null, reason: string|null }|null}
 */
export function classifyHeatmapCompany(company) {
  const symbol = upper(company?.symbol);
  if (!symbol) return null;
  const quality = storedQuality(company);
  if (quality && quality !== "HIGH") {
    return {
      symbol,
      bucket: "out",
      field: "valuationDCF.quality",
      reason: `${symbol} DCF quality is ${quality}.`,
    };
  }
  const upside = storedNumber(company, "ValuationDCF_Upside");
  if (upside != null && upside < MIN_DCF_UPSIDE) {
    return {
      symbol,
      bucket: "out",
      field: "ValuationDCF_Upside",
      reason: `${symbol} ValuationDCF_Upside is ${upside}.`,
    };
  }
  for (const id of BUY_QUALITY_CASH_IDS) {
    const value = storedNumber(company, id);
    if (value != null && value <= 0) {
      return {
        symbol,
        bucket: "out",
        field: id,
        reason: `${symbol} ${id} is ${value}.`,
      };
    }
  }
  if (!quality) {
    return { symbol, bucket: "unreadable", field: "valuationDCF.quality", reason: null };
  }
  if (upside == null) {
    return { symbol, bucket: "unreadable", field: "ValuationDCF_Upside", reason: null };
  }
  for (const id of BUY_QUALITY_CASH_IDS) {
    if (storedNumber(company, id) == null) {
      return { symbol, bucket: "unreadable", field: id, reason: null };
    }
  }
  return { symbol, bucket: "ready", field: null, reason: null };
}

/**
 * True when a heatmap/deep-dive company row already carries the three metadata
 * fields required by `evaluateEntryDecision` (ISIN, sector, and >=$1B cap or stored ADV),
 * allowing open-market ranking to prefer immediately executable candidates.
 *
 * @param {object} company
 * @returns {boolean}
 */
export function hasKnownEntryMetadata(company) {
  if (!company || typeof company !== "object") return false;
  const hasIsin = Boolean(company.isin || company.listing?.isin || company.company?.isin);
  const hasSector = Boolean(company.sector || company.company?.sector || company.listing?.sector);
  const cap = Number(company.marketCap ?? company.listing?.cap ?? company.company?.marketCap);
  const adv = Number(
    company.raw?.AverageDailyDollarVolume20Usd ?? company.metrics?.AverageDailyDollarVolume20Usd
  );
  const hasLiquidity =
    (Number.isFinite(cap) && cap >= 1_000_000_000) || (Number.isFinite(adv) && adv > 0);
  return hasIsin && hasSector && hasLiquidity;
}

/**
 * Split a ranked heatmap into the walk lists. Input order is the percentile rank.
 * Within `readySymbols`, candidates with complete entry metadata (ISIN, sector, liquidity)
 * rank ahead of metadata-incomplete rows when metadata is populated on the pool.
 *
 * @param {Array<object>} companies
 */
export function classifyHeatmapCompanies(companies) {
  const readyExec = [];
  const readyOther = [];
  const unreadableSymbols = [];
  const storeRejects = [];
  const seen = new Set();
  for (const company of companies || []) {
    const row = classifyHeatmapCompany(company);
    if (!row || seen.has(row.symbol)) continue;
    seen.add(row.symbol);
    if (row.bucket === "ready") {
      if (hasKnownEntryMetadata(company)) readyExec.push(row.symbol);
      else readyOther.push(row.symbol);
    } else if (row.bucket === "out") {
      storeRejects.push({ symbol: row.symbol, field: row.field, reason: row.reason });
    } else unreadableSymbols.push(row.symbol);
  }
  return {
    readySymbols: [...readyExec, ...readyOther],
    unreadableSymbols,
    storeRejects,
  };
}
