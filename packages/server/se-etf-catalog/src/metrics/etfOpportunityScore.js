/**
 * Label medians, opportunity score, and the execution-liquidity flag.
 * Mid-ranks stay raw. This module flips only the inputs the score treats as lower-is-better.
 */

import { calculateMidRankPercentile } from "./midRankPercentile.js";

/** A label median is stored once two members exist. Heatmap percentiles stay at three. */
export const ETF_LABEL_MEDIAN_MIN_COUNT = 2;

export const ETF_OPPORTUNITY_SCORE_METRIC_ID = "EtfOpportunityScore";
export const ETF_LIQUID_ELIGIBLE_METRIC_ID = "etfLiquidEligible";

export const ETF_ADV_METRIC_ID = "ADV_90D";
export const ETF_SPREAD_METRIC_ID = "MEDIAN_BID_ASK_SPREAD_30D";

/** Minimum average daily dollar volume. A missing volume is not eligible. */
export const ETF_LIQUID_MIN_ADV = 500_000;

/** At least this many of the six score inputs must be present. */
export const ETF_OPPORTUNITY_MIN_INPUTS = 5;

/**
 * Bank ids whose label median is persisted.
 * Drawdown and the one-week return use the provider bank ids already written by the metric bank.
 */
export const ETF_LABEL_MEDIAN_METRIC_IDS = Object.freeze([
  "provider:DrawdownFrom52WHigh",
  "provider:PriceChange1W",
  "SORTINO_RATIO",
  "CALMAR_RATIO",
  "JENSENS_ALPHA",
  "NET_EXPENSE_RATIO",
  "MEDIAN_BID_ASK_SPREAD_30D",
  "TRAILING_TTM_DISTRIBUTION_YIELD",
]);

/**
 * Score inputs. `invert` is the score's own direction, not the catalog ranking flag.
 * A deep drawdown and a down week score toward 1.
 */
export const ETF_OPPORTUNITY_COMPONENTS = Object.freeze([
  { metricId: "provider:DrawdownFrom52WHigh", weight: 0.25, invert: true },
  { metricId: "provider:PriceChange1W", weight: 0.2, invert: true },
  { metricId: "SORTINO_RATIO", weight: 0.2, invert: false },
  { metricId: "JENSENS_ALPHA", weight: 0.15, invert: false },
  { metricId: "CALMAR_RATIO", weight: 0.1, invert: false },
  { metricId: "TRAILING_TTM_DISTRIBUTION_YIELD", weight: 0.1, invert: false },
]);

/** Label-percentile duel. Each term is already favorable: 1.00 is the good end. */
export const ETF_DUEL_FIELDS = Object.freeze([
  { metricId: "provider:DrawdownFrom52WHigh", invert: true },
  { metricId: "provider:PriceChange1W", invert: true },
  { metricId: "SORTINO_RATIO", invert: false },
  { metricId: "JENSENS_ALPHA", invert: false },
  { metricId: "NET_EXPENSE_RATIO", invert: true },
  { metricId: "TRAILING_TTM_DISTRIBUTION_YIELD", invert: false },
]);

function finiteOrNull(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

/**
 * Median of the finite values. Null when fewer than two exist.
 * An even count averages the two central values.
 *
 * @param {Array<unknown>} values
 */
export function labelMedian(values) {
  const finite = (Array.isArray(values) ? values : [])
    .map(finiteOrNull)
    .filter((value) => value != null)
    .sort((a, b) => a - b);
  if (finite.length < 2) return null;
  const mid = Math.floor(finite.length / 2);
  if (finite.length % 2 === 1) return finite[mid];
  return (finite[mid - 1] + finite[mid]) / 2;
}

/**
 * Mid-rank of one raw value inside its label. Null when the rank cannot be computed.
 * `invert` turns the lowest raw value into 1.
 *
 * @param {unknown} rawValue
 * @param {Array<unknown>} peerValues
 * @param {boolean} invert
 */
export function orientedLabelPct(rawValue, peerValues, invert) {
  const pct = calculateMidRankPercentile(finiteOrNull(rawValue), peerValues);
  if (pct == null) return null;
  return invert ? 1 - pct : pct;
}

/**
 * Weighted mean of the oriented inputs that exist.
 * Null when fewer than five are finite. A missing input is omitted, not treated as zero.
 *
 * @param {Array<{ weight?: unknown, value?: unknown }>} parts
 */
export function etfOpportunityScore(parts = []) {
  const active = [];
  for (const part of parts) {
    const value = finiteOrNull(part?.value);
    const weight = finiteOrNull(part?.weight);
    if (value == null || weight == null || weight <= 0) continue;
    active.push({ value, weight });
  }
  if (active.length < ETF_OPPORTUNITY_MIN_INPUTS) return null;
  const weightSum = active.reduce((sum, part) => sum + part.weight, 0);
  if (weightSum <= 0) return null;
  const total = active.reduce((sum, part) => sum + part.weight * part.value, 0);
  const score = total / weightSum;
  return Number.isFinite(score) ? score : null;
}

/**
 * Score one symbol from raw bank values already grouped by symbol.
 * Peer ranks use only the symbols in `valuesBySymbol`.
 *
 * @param {string} symbol
 * @param {Record<string, Record<string, unknown>>} valuesBySymbol
 */
export function scoreSymbolInLabel(symbol, valuesBySymbol) {
  const rows = valuesBySymbol || {};
  const symbols = Object.keys(rows);
  const parts = ETF_OPPORTUNITY_COMPONENTS.map((component) => {
    const peerValues = symbols.map((peer) => rows[peer]?.[component.metricId]);
    return {
      weight: component.weight,
      value: orientedLabelPct(rows[symbol]?.[component.metricId], peerValues, component.invert),
    };
  });
  return etfOpportunityScore(parts);
}

/**
 * Six favorable label ranks. A missing rank stays null and keeps its position.
 *
 * @param {string} symbol
 * @param {Record<string, Record<string, unknown>>} valuesBySymbol
 * @returns {Array<number|null>}
 */
export function etfDuelVector(symbol, valuesBySymbol) {
  const rows = valuesBySymbol || {};
  const symbols = Object.keys(rows);
  return ETF_DUEL_FIELDS.map((field) =>
    orientedLabelPct(
      rows[symbol]?.[field.metricId],
      symbols.map((peer) => rows[peer]?.[field.metricId]),
      field.invert
    )
  );
}

/**
 * True only when average daily dollar volume is stored and at least $500,000.
 *
 * @param {unknown} adv
 */
export function etfLiquidEligible(adv) {
  const dollarVolume = finiteOrNull(adv);
  return dollarVolume != null && dollarVolume >= ETF_LIQUID_MIN_ADV;
}
