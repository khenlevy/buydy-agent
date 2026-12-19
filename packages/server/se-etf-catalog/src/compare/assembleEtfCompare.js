/**
 * Build the ETF compare response from rows the API already loaded. Pure.
 *
 * Cells keep the raw value and the stored peer percentile side by side. The
 * percentile is the raw rank (higher value = higher rank); the client turns it
 * into a "better than X% of peers" score with the metric's ranking direction.
 */
import { buildEtfCompareMetricDef } from "./etfCompareMetrics.js";
import { ETF_COMPARE_ANCHOR_OPTIONS } from "./etfCompareAnchors.js";
import { etfCompareTicker } from "./etfCompareParams.js";

/** Null reason when etf_metrics has no row at all for the pair. */
export const ETF_COMPARE_NO_DATA = "NO_DATA";

const key = (...parts) => parts.join("\u0000");

/**
 * @param {{
 *   symbols: string[],
 *   uiMetricIds: string[],
 *   anchor: string,
 *   anchors: Map<string, { labelId: string|null, name: string|null, rootId: string|null, size: number|null, nullReason: string|null }>,
 *   nameBySymbol: Map<string, string>,
 *   valueRows: { symbol: string, metricId: string, value: number|null, nullReason?: string|null }[],
 *   percentileRows: { symbol: string, labelId: string, metricId: string, percentileScore: number|null, validPeerCount?: number|null }[],
 *   asOfDate?: Date|string|null,
 * }} input
 */
export function assembleEtfCompare({
  symbols,
  uiMetricIds,
  anchor,
  anchors,
  nameBySymbol,
  valueRows,
  percentileRows,
  asOfDate = null,
}) {
  const metrics = uiMetricIds.map((id) => buildEtfCompareMetricDef(id)).filter(Boolean);
  const found = symbols.filter((s) => nameBySymbol.has(s));
  const missing = symbols.filter((s) => !nameBySymbol.has(s));

  const values = new Map(valueRows.map((r) => [key(r.symbol, r.metricId), r]));
  const percentiles = new Map(percentileRows.map((r) => [key(r.symbol, r.labelId, r.metricId), r]));

  /** @type {Record<string, Record<string, { value: number|null, nullReason: string|null, percentile: number|null, peerCount: number|null }>>} */
  const cells = {};
  for (const symbol of found) {
    const group = anchors.get(symbol);
    cells[symbol] = {};
    for (const m of metrics) {
      const v = values.get(key(symbol, m.bankMetricId));
      const value = typeof v?.value === "number" && Number.isFinite(v.value) ? v.value : null;
      const p = group?.labelId ? percentiles.get(key(symbol, group.labelId, m.bankMetricId)) : null;
      const score = typeof p?.percentileScore === "number" ? p.percentileScore : null;
      cells[symbol][m.id] = {
        value,
        nullReason: value == null ? (v?.nullReason ?? ETF_COMPARE_NO_DATA) : null,
        percentile: value == null ? null : score,
        peerCount: score == null ? null : (p?.validPeerCount ?? null),
      };
    }
  }

  return {
    asOfDate: asOfDate ? new Date(asOfDate).toISOString() : null,
    anchor,
    anchorOptions: ETF_COMPARE_ANCHOR_OPTIONS,
    metrics,
    etfs: found.map((symbol) => {
      const group = anchors.get(symbol) ?? null;
      return {
        symbol,
        ticker: etfCompareTicker(symbol),
        name: nameBySymbol.get(symbol) || etfCompareTicker(symbol),
        peerGroup: group?.labelId
          ? { labelId: group.labelId, name: group.name, rootId: group.rootId, size: group.size }
          : null,
        peerGroupNullReason: group?.labelId ? null : (group?.nullReason ?? null),
      };
    }),
    missing: missing.map((s) => etfCompareTicker(s)),
    cells,
  };
}
