/** Heatmap price-change slider bands (percent) applied to a company's stored PriceChange metrics. */
import {
  HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD,
  isWholeRangePriceFilter,
} from "@buydy/iso-business-types";
import { readRawMetric } from "./readRawMetric.js";

/**
 * A whole-range or unknown period passes; a missing change fails an active band.
 *
 * @param {Record<string, unknown>} company
 * @param {Record<string, [number, number]>} [priceRangeFilters] period → [minPct, maxPct]
 */
export function passesPriceRangeFilters(company, priceRangeFilters = {}) {
  if (!priceRangeFilters || typeof priceRangeFilters !== "object") return true;
  for (const [period, range] of Object.entries(priceRangeFilters)) {
    if (isWholeRangePriceFilter(range)) continue;
    const metricKey = HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD[period];
    if (!metricKey) continue;
    const rawChange = readRawMetric(company, metricKey);
    if (rawChange === null || rawChange === undefined || !Number.isFinite(Number(rawChange))) {
      return false;
    }
    const pct = Number(rawChange) * 100;
    const [minPct, maxPct] = range;
    if (pct < minPct || pct > maxPct) return false;
  }
  return true;
}
