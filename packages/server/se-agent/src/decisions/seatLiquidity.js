import { ETF_METRICS_V1_0 } from "@buydy/se-etf-catalog/metrics/etfMetricBankConstants.js";
import { ETF_PERCENTILES_V1_0 } from "@buydy/se-etf-catalog/metrics/etfPercentileRules.js";
import { loadListingFxRates, seatPriceUsd } from "./seatPrice.js";
import { caseToOpportunity } from "../journal/slate/caseOpportunity.js";
import { evidenceFromDeepDive } from "../research/case/evidence/deepDiveEvidence.js";
import { evidenceFromEtfHeatmap } from "../research/case/evidence/etfEvidence.js";
import { shapeCompanyDeepDive } from "../shapers/companyDeepDive.js";
import { finiteReading } from "../shared/numbers.js";

function upper(symbol) {
  return String(symbol || "")
    .trim()
    .toUpperCase();
}

function splitSymbol(symbol) {
  const dot = symbol.lastIndexOf(".");
  if (dot <= 0) return null;
  return { code: symbol.slice(0, dot), exchange: symbol.slice(dot + 1) };
}

/** Readings are stored under `metrics` on a metrics document. A flat document is read as is. */
function readingsOf(doc) {
  return doc?.metrics && typeof doc.metrics === "object" ? doc.metrics : doc;
}

/** Large sub-documents no seat check reads, for either document shape. */
const SKIPPED_FIELDS = Object.freeze({
  "metrics._pricePerformanceMetadata": 0,
  "metrics.valuationDCF.sensitivityMatrix": 0,
  _pricePerformanceMetadata: 0,
  "valuationDCF.sensitivityMatrix": 0,
});

/**
 * The seat's readings rebuilt from its stored metrics document, through the same deep dive
 * path a research pass uses. A seat is never researched again while it holds its spot, so
 * without this its signs stay as they were on the day it was seated. A fund's document holds
 * stock-style readings its seat does not use, so a fund gets none.
 */
function storedReadings(symbol, doc) {
  if (doc.instrumentType === "etf") return {};
  const metrics = readingsOf(doc);
  const company = shapeCompanyDeepDive({
    metrics,
    metricsLastUpdated: doc.lastUpdated || doc.updatedAt || metrics._lastAttempt || null,
  });
  const { findings } = evidenceFromDeepDive(company);
  const row = caseToOpportunity({ symbol, status: "OPEN", findings });
  if (!row || row.type !== "stock") return {};
  return {
    signs: row.signs,
    metricsAsOf: row.metricsAsOf,
    dcfQuality: row.dcfQuality,
    dcfReason: row.dcfReason,
    upsidePct: row.upsidePct,
    cashQuality: row.cashQuality,
    priceObservedAt: row.priceObservedAt,
  };
}

async function toArray(cursor) {
  if (!cursor) return [];
  if (typeof cursor.toArray === "function") return cursor.toArray();
  if (Array.isArray(cursor)) return cursor;
  return [];
}

/**
 * A seated fund's readings rebuilt from the stored fund metric bank and its label ranks,
 * through the same ETF briefing path a research pass uses. `labels` names each fund's seated
 * label; a fund without one takes the label with the most ranks, as the briefing does.
 *
 * @returns {Promise<Record<string, { signs: object, metricsAsOf: string|null }>>}
 */
async function storedFundReadings(db, symbols, labels = {}) {
  if (!symbols.length) return {};
  const [bank, ranks] = await Promise.all([
    toArray(
      db.collection("etf_metrics").find(
        {
          symbol: { $in: symbols },
          calculationVersion: ETF_METRICS_V1_0,
          nullReason: null,
          value: { $type: "number" },
        },
        { projection: { symbol: 1, metricId: 1, value: 1, asOfDate: 1 } }
      )
    ),
    toArray(
      db.collection("etf_label_percentiles").find(
        {
          symbol: { $in: symbols },
          calculationVersion: ETF_PERCENTILES_V1_0,
          percentileScore: { $type: "number" },
        },
        { projection: { symbol: 1, labelId: 1, metricId: 1, percentileScore: 1 } }
      )
    ),
  ]);
  const out = {};
  for (const symbol of symbols) {
    const own = bank.filter((doc) => upper(doc.symbol) === symbol);
    if (!own.length) continue;
    const raw = Object.fromEntries(own.map((doc) => [doc.metricId, doc.value]));
    const byLabel = new Map();
    for (const doc of ranks) {
      if (upper(doc.symbol) !== symbol) continue;
      if (labels[symbol] && doc.labelId !== labels[symbol]) continue;
      if (!byLabel.has(doc.labelId)) byLabel.set(doc.labelId, {});
      byLabel.get(doc.labelId)[doc.metricId] = doc.percentileScore;
    }
    const rows = byLabel.size
      ? [...byLabel].map(([labelId, labelPercentiles]) => ({
          symbol,
          labelId,
          raw,
          labelPercentiles,
        }))
      : [{ symbol, labelId: labels[symbol] || null, raw, labelPercentiles: {} }];
    const { findings } = evidenceFromEtfHeatmap({ focusedSymbol: symbol, rows });
    const asOf = own.map((doc) => new Date(doc.asOfDate).getTime()).filter(Number.isFinite);
    const metricsAsOf = asOf.length ? new Date(Math.max(...asOf)).toISOString() : null;
    const fundFindings = { ...findings, metricsAsOf };
    const row = caseToOpportunity({ symbol, status: "OPEN", findings: fundFindings });
    if (row?.type === "etf") out[symbol] = { signs: row.signs, metricsAsOf };
  }
  return out;
}

/**
 * Stored ADV, USD cap, USD price, and current readings for the stocks and funds already on the board.
 * A symbol with neither a metrics document nor an exchange-symbol cap is omitted
 * so the seat gate leaves it unstamped. A document that lacks a number is stamped null.
 *
 * @param {{ collection: Function }|null|undefined} db
 * @param {string[]} symbols
 * @param {{ etfLabels?: Record<string, string> }} [options] each seated fund's label
 * @returns {Promise<Record<string, { averageDailyDollarVolume20Usd: number|null, marketCapUsd: number|null, priceUsd: number|null, signs?: object, metricsAsOf?: string|null, dcfQuality?: string|null, dcfReason?: string|null, upsidePct?: number|null, cashQuality?: object|null, priceObservedAt?: string|null }>>}
 */
export async function loadSeatLiquidityBySymbol(db, symbols, options = {}) {
  const list = [...new Set((symbols || []).map(upper).filter((symbol) => symbol.includes(".")))];
  if (!list.length || !db || typeof db.collection !== "function") return {};
  const parts = list.map(splitSymbol).filter(Boolean);
  const metrics = await toArray(
    db.collection("metrics").find({ symbol: { $in: list } }, { projection: SKIPPED_FIELDS })
  );
  const caps = await toArray(
    db.collection("exchange_symbols").aggregate([
      { $match: { exchangeCode: { $in: [...new Set(parts.map((row) => row.exchange))] } } },
      { $unwind: "$symbols" },
      { $match: { "symbols.Code": { $in: [...new Set(parts.map((row) => row.code))] } } },
      {
        $project: {
          _id: 0,
          exchangeCode: 1,
          code: "$symbols.Code",
          cap: "$symbols.cap",
        },
      },
    ])
  );
  const capBySymbol = new Map();
  for (const row of caps) {
    const symbol = `${row.code}.${row.exchangeCode}`.toUpperCase();
    if (list.includes(symbol)) capBySymbol.set(symbol, finiteReading(row.cap));
  }
  const metricBy = new Map(metrics.map((doc) => [upper(doc.symbol), doc]));
  const fxRates = await loadListingFxRates(
    db,
    metrics.map((doc) => readingsOf(doc).valuationDCF)
  );
  const out = {};
  for (const symbol of list) {
    const doc = metricBy.get(symbol);
    const hasCap = capBySymbol.has(symbol);
    if (!doc && !hasCap) continue;
    const readings = readingsOf(doc);
    out[symbol] = {
      averageDailyDollarVolume20Usd: doc
        ? finiteReading(readings.AverageDailyDollarVolume20Usd)
        : null,
      marketCapUsd: hasCap ? capBySymbol.get(symbol) : null,
      priceUsd: doc ? seatPriceUsd(readings.valuationDCF, fxRates) : null,
      ...(doc ? storedReadings(symbol, doc) : {}),
    };
  }
  const funds = list.filter(
    (symbol) => metricBy.get(symbol)?.instrumentType === "etf" || options.etfLabels?.[symbol]
  );
  const fundReadings = await storedFundReadings(db, funds, options.etfLabels);
  for (const [symbol, readings] of Object.entries(fundReadings)) {
    out[symbol] = { ...(out[symbol] || {}), ...readings };
  }
  return out;
}
