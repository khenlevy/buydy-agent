// Heatmap company -> opportunity row for the open-market buy plan, and board/screen row merge.
import { cashQualityFromReadings } from "../cashQualityLabel.js";
import { BUY_QUALITY_CASH_IDS } from "../buyQualityBar.js";
import { finiteReading } from "../../shared/numbers.js";
import { upperText } from "../../shared/text.js";

const ROW_SIGN_IDS = Object.freeze(["ValuationDCF_Upside", ...BUY_QUALITY_CASH_IDS]);

function storedSigns(company) {
  const raw = company?.raw && typeof company.raw === "object" ? company.raw : {};
  const signs = {};
  for (const id of ROW_SIGN_IDS) {
    const value = finiteReading(raw[id]);
    if (value != null) signs[id] = value;
  }
  return signs;
}

function storedDcfQuality(company) {
  const quality = upperText(company?.dcfQuality || company?.metrics?.valuationDCF?.quality);
  return quality === "HIGH" || quality === "LOW" ? quality : "N/A";
}

/**
 * Heatmap company → opportunity row shape for {@link openMarketBuyPlan} / execute.
 *
 * @param {object} company
 */
export function opportunityRowFromHeatmapCompany(company) {
  const symbol = upperText(company?.symbol);
  if (!symbol) return null;
  const signs = storedSigns(company);
  return {
    symbol,
    type: "stock",
    dcfQuality: storedDcfQuality(company),
    upsidePct: finiteReading(signs.ValuationDCF_Upside),
    sector: company?.sector || null,
    industry: company?.industry || null,
    isin: company?.isin || null,
    marketCap: company?.marketCap ?? null,
    signs,
    cashQuality: cashQualityFromReadings(company, signs),
    score: Number(company?.opportunityScore) || 0,
    oneLiner: "Open-market heatmap ready row.",
  };
}

/**
 * Merge seated board rows with open-market screen rows. Board wins on symbol clash.
 *
 * @param {Array<object>} boardRows
 * @param {Array<object>} screenRows
 */
export function mergeOpenMarketBuyRows(boardRows = [], screenRows = []) {
  const bySymbol = new Map();
  for (const row of [...(boardRows || []), ...(screenRows || [])]) {
    const symbol = upperText(row?.symbol);
    if (!symbol || bySymbol.has(symbol)) continue;
    bySymbol.set(symbol, row);
  }
  return [...bySymbol.values()];
}
