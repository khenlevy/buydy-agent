import { ETF_METRIC_RANKING_DIRECTIONS, ETF_METRIC_SOURCES } from "./etfMetricBankConstants.js";

/** @typedef {'structural'|'market'} HeatmapVisualFamily */
/** @typedef {'percent'|'percentPoints'|'currency'|'ratio'} HeatmapDisplayFormat */

/**
 * @param {string|null|undefined} rankingDirection
 * @returns {boolean}
 */
export function rankingDirectionToLowerIsBetter(rankingDirection) {
  return rankingDirection === ETF_METRIC_RANKING_DIRECTIONS.LOWER_IS_BETTER;
}

/**
 * Market-style metrics color by raw peer rank (higher return = greener).
 * Structural metrics use directional score (lowerIsBetter inverts when set).
 *
 * @param {{ sourceMetricId?: string|null, source?: string|null, group?: string|null }} def
 * @returns {HeatmapVisualFamily}
 */
export function resolveHeatmapVisualFamily(def) {
  const id = def?.sourceMetricId || "";
  const source = def?.source;
  const group = def?.group || "";

  if (source === ETF_METRIC_SOURCES.BUYDY) {
    if (/^PriceChange/.test(id)) return "market";
    if (id === "DrawdownFrom52WHigh") return "market";
    if (id === "DistanceFrom50DMA" || id === "DistanceFrom200DMA") return "market";
    return "structural";
  }

  if (group === "Performance" && /^etfReturn/.test(id)) return "market";
  if (id === "etfExpectedReturn3Y") return "market";

  return "structural";
}

/**
 * @param {{ format?: string|null, type?: string|null }|null|undefined} fieldDef
 * @param {{ unit?: string|null, format?: string|null }|null|undefined} bankDef
 * @returns {HeatmapDisplayFormat}
 */
export function resolveHeatmapDisplayFormat(fieldDef, bankDef) {
  const fieldFormat = fieldDef?.format;
  if (fieldFormat === "percent" || fieldFormat === "percentPoints") return "percent";
  if (bankDef?.format === "percent" || bankDef?.format === "percentPoints") return "percent";
  if (bankDef?.unit === "usd" || fieldFormat === "currency") return "currency";
  return "ratio";
}

/**
 * Heatmap cell/sort display props derived from metric bank + field registry.
 *
 * @param {{ rankingDirection?: string|null, sourceMetricId?: string|null, source?: string|null, group?: string|null, unit?: string|null, format?: string|null }} bankDef
 * @param {{ format?: string|null, type?: string|null }|null|undefined} [fieldDef]
 */
export function buildHeatmapMetricDisplayProps(bankDef, fieldDef) {
  const rankingDirection = bankDef?.rankingDirection ?? ETF_METRIC_RANKING_DIRECTIONS.DESCRIPTIVE;
  return {
    rankingDirection,
    lowerIsBetter: rankingDirectionToLowerIsBetter(rankingDirection),
    visualFamily: resolveHeatmapVisualFamily(bankDef),
    format: resolveHeatmapDisplayFormat(fieldDef, bankDef),
  };
}
