import { finiteReading } from "../../shared/numbers.js";
import { scaleMinorQuoteCompany } from "../portfolio/minorQuoteScale.js";

const READING_IDS = Object.freeze([
  "ValuationDCF_Upside",
  "FCFYieldCurrent",
  "CashROECurrent",
  "CapexToOcf",
  "AccrualGapToSalesCurrent",
  "EBITMarginCurrent",
  "EBITMarginChange1Y",
  "GrossMarginCurrent",
  "GrossMarginChange1Y",
  "GrossProfitToAssetsCurrent",
  "RevenueGrowth1Y",
  "InterestCoverageCurrent",
  "NetDebtToEBITDACurrent",
  "DistanceFrom6MLow",
  "DistanceFrom1YLow",
  "PriceChange1M",
  "PriceChange3M",
  "AverageDailyDollarVolume20Usd",
]);

function reading(company, row, id) {
  const metrics = company?.metrics && typeof company.metrics === "object" ? company.metrics : {};
  const signs = row?.signs && typeof row.signs === "object" ? row.signs : {};
  return finiteReading(metrics[id] ?? signs[id] ?? row?.[id]);
}

function sectorPercentile(company, row, id) {
  const fromMetrics =
    company?.metrics?.percentiles?.sector?.[id] ?? company?.percentiles?.sector?.[id];
  const fromSigns = row?.signs?.[`sector:${id}`];
  return finiteReading(fromMetrics ?? fromSigns);
}

/**
 * ATR as a percent of price only when both numbers are already in the same quote units.
 * A missing ATR or price is null. USD limit price is not mixed with a native ATR.
 */
function atrPct(company) {
  const scaled = scaleMinorQuoteCompany(company);
  const atr = finiteReading(scaled?.technicals?.atr14 ?? scaled?.metrics?.atr14);
  const quote = finiteReading(
    scaled?.metrics?.valuationDCF?.currentPrice ??
      scaled?.metrics?.valuationDCF?.inputs?.currentPrice ??
      scaled?.models?.dcf?.currentPrice
  );
  if (atr == null || !(quote > 0)) return null;
  return (atr / quote) * 100;
}

/**
 * Frozen readings at the moment of a buy. Missing values stay null. Keys are never omitted.
 *
 * @param {{ company?: object, row?: object, price?: object, sizing?: object, verdicts?: object, now?: Date }} input
 */
export function buildEntrySnapshot(input = {}) {
  const { company, row, sizing, verdicts } = input;
  const now = input.now instanceof Date ? input.now : new Date();
  const readings = {};
  for (const id of READING_IDS) readings[id] = reading(company, row, id);
  readings.terminalValueShare = finiteReading(
    company?.metrics?.valuationDCF?.terminalValueShare ?? row?.signs?.terminalValueShare
  );
  readings.dcfUpsideHighWacc = finiteReading(
    company?.metrics?.valuationDCF?.upsideHighWacc ?? row?.signs?.dcfUpsideHighWacc
  );
  readings.atrPct = atrPct(company);
  const sized = sizing?.sized?.sizing || sizing || {};
  return {
    at: now.toISOString(),
    archetype: row?.archetype || company?.archetype || null,
    exchange: row?.exchange || company?.listing?.exchange || null,
    sector: row?.sector || company?.company?.sector || null,
    industry: row?.industry || company?.company?.industry || null,
    readings,
    percentiles: {
      sector: {
        GrossProfitToAssetsCurrent: sectorPercentile(company, row, "GrossProfitToAssetsCurrent"),
        CashROECurrent: sectorPercentile(company, row, "CashROECurrent"),
      },
    },
    sizing: {
      basePct: finiteReading(sized.basePct ?? sized.tranchePct),
      finalPct: finiteReading(sized.finalPct ?? sized.tranchePct),
      tier: sized.tier || null,
      volScale: finiteReading(sized.volScale),
    },
    verdicts: verdicts && typeof verdicts === "object" ? verdicts : {},
  };
}
