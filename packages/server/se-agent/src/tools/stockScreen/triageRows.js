const TRIAGE_IDS = [
  "LoserDislocationScore",
  "PriceChange6M",
  "FCFYieldCurrent",
  "MultipleCompression1Y",
  "NetDebtToEBITDACurrent",
  "ValuationDCF_Upside",
  "CashROECurrent",
  "CfoToNetIncomeCurrent",
  "FCFConversionCurrent",
];
const MAX_TRIAGE_ROWS = 2000;

/** Stored triage readings for one company. A missing value is omitted, never filled. */
function triageReadings(company) {
  const raw = {};
  const sector = {};
  const industry = {};
  for (const id of TRIAGE_IDS) {
    const value = company?.raw?.[id] ?? company?.metrics?.[id];
    if (value != null) raw[id] = value;
    const sectorPct =
      company?.percentiles?.sector?.[id] ?? company?.metrics?.percentiles?.sector?.[id];
    const industryPct =
      company?.percentiles?.industry?.[id] ?? company?.metrics?.percentiles?.industry?.[id];
    if (sectorPct != null) sector[id] = sectorPct;
    if (industryPct != null) industry[id] = industryPct;
  }
  return { raw, sector, industry };
}

/**
 * Every listed stock by sector, for the walk to skip a sector the book has filled. Not capped like
 * the triage rows: a whole-market screen lists about 6,500 names, and one without a sector here
 * would be researched and then refused.
 *
 * @returns {Record<string, string[]>}
 */
export function symbolsBySector(companies) {
  const out = {};
  for (const company of Array.isArray(companies) ? companies : []) {
    const symbol = String(company?.symbol || "").toUpperCase();
    const sector = String(company?.sector || "").trim();
    if (!symbol || !sector || company.type === "etf") continue;
    (out[sector] ||= []).push(symbol);
  }
  return out;
}

/** Compact rows the research store keeps for triage (at most 2000). */
export function slimTriageRows(companies) {
  const rows = [];
  for (const company of Array.isArray(companies) ? companies : []) {
    const symbol = String(company?.symbol || "").toUpperCase();
    if (!symbol) continue;
    const { raw, sector, industry } = triageReadings(company);
    rows.push({
      symbol,
      sector: company.sector || null,
      industry: company.industry || null,
      dcfQuality: company.dcfQuality ?? company.metrics?.valuationDCF?.quality ?? null,
      type: company.type || null,
      etfLabel: company.etfLabel || company.label || null,
      raw,
      percentiles: { sector, industry },
    });
    if (rows.length >= MAX_TRIAGE_ROWS) break;
  }
  return rows;
}
