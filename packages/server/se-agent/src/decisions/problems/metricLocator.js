import { getMetricsMapByType } from "@buydy/iso-business-types";
import { getNestedValue } from "@buydy/iso-js";
import { finiteReading } from "../../shared/numbers.js";

const DCF_UPSIDE_PATH_ID = "valuationDCF.upsidePct";
const DCF_UPSIDE_STORED_ID = "ValuationDCF_Upside";
const SCOPE_PREFIXES = Object.freeze(["sector", "industry", "label"]);

/** Fixed locators for ids that are not catalog metrics. */
const SPECIAL_LOCATORS = Object.freeze({
  etfLabel: {
    field: "etfLabel",
    collection: "fundamentals",
    path: "fundamentals.computedLabels",
    job: "syncEtfCatalogFundamentals",
  },
  "valuationDCF.quality": {
    field: "valuationDCF.quality",
    collection: "metrics",
    path: "metrics.valuationDCF.quality",
    job: "syncMetricsValuationLargeCap",
  },
});

/** Ordered path rules: the first match names the job that writes the path. */
const JOB_BY_PATH = Object.freeze([
  [(path) => path.includes("percentiles.sector"), "syncSectorPercentiles"],
  [(path) => path.includes("percentiles.industry"), "syncIndustryPercentiles"],
  [(path) => path.startsWith("etf_label_percentiles."), "syncEtfLabelPercentiles"],
  [(path) => path.startsWith("etf_metrics."), "syncEtfMetricBank"],
  [(path) => path.includes("computedLabels"), "syncEtfCatalogFundamentals"],
  [(path) => path.includes("valuationDCF"), "syncMetricsValuationLargeCap"],
  [(path, field) => /PriceToEarnings|PriceChange/.test(field), "syncPricePerformanceLargeCap"],
]);

let metricMap;

/** Catalog metrics keyed by id, loaded once. */
export function metricsMeta() {
  if (!metricMap) metricMap = getMetricsMapByType();
  return metricMap;
}

function jobFor(path, field) {
  const text = String(path || "");
  const fieldText = String(field || "");
  const hit = JOB_BY_PATH.find(([matches]) => matches(text, fieldText));
  return hit ? hit[1] : "syncMetricsLargeCap";
}

function splitScope(field, scope) {
  const text = String(field || "");
  for (const prefix of SCOPE_PREFIXES) {
    if (text.startsWith(`${prefix}:`))
      return { scopeName: prefix, id: text.slice(prefix.length + 1) };
  }
  return { scopeName: scope, id: text };
}

function scopedLocator(scopeName, storedId, db) {
  if (scopeName === "label") {
    return {
      field: storedId,
      collection: "etf_label_percentiles",
      path: `etf_label_percentiles.${storedId}`,
      job: "syncEtfLabelPercentiles",
    };
  }
  if (scopeName === "etf") {
    return {
      field: storedId,
      collection: "etf_metrics",
      path: `etf_metrics.${storedId}`,
      job: "syncEtfMetricBank",
    };
  }
  const path =
    scopeName === "sector" || scopeName === "industry"
      ? `metrics.percentiles.${scopeName}.${db}`
      : `metrics.${db}`;
  return {
    field: storedId,
    collection: "metrics",
    path,
    job: jobFor(path, storedId),
  };
}

/**
 * Mongo location for one metric id. Prefixes sector:, industry:, and label: pick the percentile collection.
 * @param {string} field
 * @param {"raw"|"sector"|"industry"|"label"|"etf"} [scope]
 */
export function metricLocator(field, scope = "raw") {
  const { scopeName, id } = splitScope(field, scope);
  const special = SPECIAL_LOCATORS[id];
  if (special) return { ...special };
  const isDcfUpside = id === DCF_UPSIDE_PATH_ID;
  const db = isDcfUpside ? DCF_UPSIDE_PATH_ID : metricsMeta()[id]?.dbField || id;
  const storedId = isDcfUpside ? DCF_UPSIDE_STORED_ID : id;
  return scopedLocator(scopeName, storedId, db);
}

/**
 * A stored number by metric id, or by its catalog dbField (dotted paths are nested).
 * @param {object} bag
 * @param {string} metricId
 */
export function storedNumber(bag, metricId) {
  if (!bag || typeof bag !== "object") return null;
  const direct = finiteReading(bag[metricId]);
  if (direct != null) return direct;
  const db = metricsMeta()[metricId]?.dbField;
  if (!db) return null;
  const nested = db.includes(".") ? getNestedValue(bag, db.split(".")) : bag[db];
  return finiteReading(nested);
}
