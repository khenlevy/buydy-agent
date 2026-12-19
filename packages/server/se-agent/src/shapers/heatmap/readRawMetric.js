/** Reads one raw heatmap cell: identity fields from the row, metrics from `raw` (flat key, then dbField path). */
import { getNestedValue } from "@buydy/iso-js";
import { metricsMeta } from "./metricsMeta.js";

const ROW_FIELDS = new Set(["symbol", "sector", "industry", "countryISO"]);

/**
 * @param {Record<string, unknown>|null|undefined} company
 * @param {string} field metric id or identity field
 */
export function readRawMetric(company, field) {
  if (!company) return undefined;
  if (ROW_FIELDS.has(field)) return company[field];
  const direct = company.raw?.[field];
  if (direct !== undefined) return direct;
  const dbField = metricsMeta[field]?.dbField || field;
  return getNestedValue(company.raw || {}, dbField.split("."));
}
