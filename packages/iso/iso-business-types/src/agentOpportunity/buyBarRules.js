/** Stock buy-bar thresholds and the PASS / FAIL / PENDING verdict for each bar number. */
import { STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER } from '../stockHeatmapViews/viewFilters.js';

/** Decimal DCF upside floor. Matches the stock heatmap buy filter. */
export const AGENT_MIN_DCF_UPSIDE =
  STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER.value;

export const VERDICT = Object.freeze({
  PASS: 'PASS',
  FAIL: 'FAIL',
  PENDING: 'PENDING',
});

/** PENDING when no reading, else PASS / FAIL from the predicate. */
function verdictOf(value, passes) {
  if (value == null) return VERDICT.PENDING;
  return passes(value) ? VERDICT.PASS : VERDICT.FAIL;
}

/** @param {string} quality trimmed DCF quality ('' when missing) */
export function dcfQualityVerdict(quality) {
  return verdictOf(quality || null, (value) => value.toUpperCase() === 'HIGH');
}

/** @param {number|null} upside */
export function dcfUpsideVerdict(upside) {
  return verdictOf(upside, (value) => value >= AGENT_MIN_DCF_UPSIDE);
}

/** @param {number|null} ratio one cash-quality ratio */
export function cashRatioVerdict(ratio) {
  return verdictOf(ratio, (value) => value > 0);
}

/** PASS for any reading, PENDING when missing. */
export function observedVerdict(value) {
  return verdictOf(value, () => true);
}

export function passFailVerdict(passes) {
  return passes ? VERDICT.PASS : VERDICT.FAIL;
}
