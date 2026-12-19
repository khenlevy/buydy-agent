/**
 * Single owner of stock heatmap metric roles (visible / fetch / complete /
 * scored / contextOnly / weights). Product policy lives here; API query
 * parsing stays generic.
 */

import { PERFORMANCE_PRICE_CHANGE_METRIC_IDS } from './priceMetricIds.js';
import {
  STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
  STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS,
  STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS,
  STOCK_HEATMAP_TOP_TRIAGE_6M_COMPLETE,
  STOCK_HEATMAP_TOP_TRIAGE_6M_CONTEXT_ONLY,
  STOCK_HEATMAP_TOP_TRIAGE_6M_SCORED,
  STOCK_HEATMAP_TOP_TRIAGE_6M_WEIGHTS,
  buildStockHeatmapFetchMetrics,
  buildStockHeatmapOpportunityWeights,
  metricsSignature,
} from './stockHeatmapEligibility.js';

/** Keep in sync with STOCK_HEATMAP_TOP_TRIAGE_6M_VIEW_ID in stockHeatmapViews.js */
export const STOCK_HEATMAP_METRIC_PLAN_TOP_TRIAGE_VIEW_ID =
  '__system:stock-heatmap-top-triage-6m__';

const PRICE_CHANGE_SET = new Set(PERFORMANCE_PRICE_CHANGE_METRIC_IDS);

/**
 * @typedef {Object} StockHeatmapMetricPlan
 * @property {string|null} viewId
 * @property {string[]} visible
 * @property {string[]} fetch
 * @property {string[]} complete
 * @property {string[]} scored
 * @property {string[]} contextOnly
 * @property {Record<string, number>} weights
 */

function uniqueIds(ids = []) {
  const seen = new Set();
  const out = [];
  for (const id of ids) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Stable viewId wins, but an edited column set falls back to generic roles so
 * built-in policy is never applied to columns it was not designed for.
 * Column signature alone is the compatibility path for saved copies.
 */
function isTopTriageView({ viewId, columns }) {
  const hasColumns = Array.isArray(columns) && columns.length > 0;
  const matchesColumns =
    hasColumns &&
    metricsSignature(columns) ===
      metricsSignature(STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS);
  if (viewId === STOCK_HEATMAP_METRIC_PLAN_TOP_TRIAGE_VIEW_ID) {
    return !hasColumns || matchesColumns;
  }
  return matchesColumns;
}

function defaultContextOnly(visible) {
  return visible.filter((id) => PRICE_CHANGE_SET.has(id));
}

function defaultScored(visible, contextOnly) {
  const skip = new Set(contextOnly);
  return visible.filter((id) => !skip.has(id));
}

function defaultComplete(visible) {
  return [...visible];
}

function sanitizeWeights(weights, scored) {
  const scoredSet = new Set(scored);
  const next = {};
  if (!weights || typeof weights !== 'object') return next;
  for (const [key, value] of Object.entries(weights)) {
    if (!scoredSet.has(key)) continue;
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) next[key] = n;
  }
  return next;
}

/**
 * Invariants: complete/scored/contextOnly ⊆ visible, contextOnly ∩ scored = ∅,
 * visible ⊆ fetch, weights only on scored keys.
 *
 * @param {StockHeatmapMetricPlan} plan
 * @returns {string[]} violations (empty when valid)
 */
export function validateStockHeatmapMetricPlan(plan) {
  const violations = [];
  const visible = new Set(plan.visible);
  const fetch = new Set(plan.fetch);
  const scored = new Set(plan.scored);
  const context = new Set(plan.contextOnly);

  for (const [role, ids] of [
    ['complete', plan.complete],
    ['scored', plan.scored],
    ['contextOnly', plan.contextOnly],
  ]) {
    for (const id of ids) {
      if (!visible.has(id)) violations.push(`${role}:${id} not visible`);
    }
  }
  for (const id of plan.visible) {
    if (!fetch.has(id)) violations.push(`fetch missing visible ${id}`);
  }
  for (const id of plan.contextOnly) {
    if (scored.has(id)) violations.push(`contextOnly ${id} is scored`);
  }
  for (const key of Object.keys(plan.weights)) {
    if (!scored.has(key)) violations.push(`weight on unscored ${key}`);
  }
  for (const id of plan.scored) {
    if (context.has(id)) violations.push(`scored ${id} is contextOnly`);
  }
  return violations;
}

function assertValidPlan(plan) {
  const violations = validateStockHeatmapMetricPlan(plan);
  if (violations.length > 0) {
    throw new Error(
      `Invalid stock heatmap metric plan (${plan.viewId ?? 'custom'}): ${violations.join('; ')}`,
    );
  }
  return plan;
}

/**
 * @param {Object} [options]
 * @param {string} [options.viewId]
 * @param {string[]} [options.columns]
 * @param {string[]} [options.hiddenFetchMetrics]
 * @param {boolean} [options.onlyComplete]
 * @returns {StockHeatmapMetricPlan}
 */
export function resolveStockHeatmapMetricPlan({
  viewId = null,
  columns = [],
  hiddenFetchMetrics,
  onlyComplete = false,
} = {}) {
  const visible = uniqueIds(columns);

  if (isTopTriageView({ viewId, columns: visible })) {
    const contextOnly = [...STOCK_HEATMAP_TOP_TRIAGE_6M_CONTEXT_ONLY];
    const scored = [...STOCK_HEATMAP_TOP_TRIAGE_6M_SCORED];
    const complete = onlyComplete
      ? [...STOCK_HEATMAP_TOP_TRIAGE_6M_COMPLETE]
      : [];
    const hidden = uniqueIds([
      ...(hiddenFetchMetrics ?? STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS),
      ...STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
    ]);
    const fetch = buildStockHeatmapFetchMetrics(
      STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS,
      hidden,
    );
    return assertValidPlan({
      viewId: STOCK_HEATMAP_METRIC_PLAN_TOP_TRIAGE_VIEW_ID,
      visible: [...STOCK_HEATMAP_TOP_TRIAGE_6M_COLUMNS],
      fetch,
      complete,
      scored,
      contextOnly,
      weights: { ...STOCK_HEATMAP_TOP_TRIAGE_6M_WEIGHTS },
    });
  }

  const contextOnly = defaultContextOnly(visible);
  const scored = defaultScored(visible, contextOnly);
  const complete = onlyComplete ? defaultComplete(visible) : [];
  const hidden = uniqueIds([
    ...(hiddenFetchMetrics ?? STOCK_HEATMAP_DEFAULT_HIDDEN_FETCH_METRICS),
    ...STOCK_HEATMAP_ALWAYS_FETCH_PRICE_METRICS,
  ]);
  const fetch = buildStockHeatmapFetchMetrics(visible, hidden);
  const weights = sanitizeWeights(
    buildStockHeatmapOpportunityWeights(visible),
    scored,
  );

  return assertValidPlan({
    viewId: viewId || null,
    visible,
    fetch,
    complete,
    scored,
    contextOnly,
    weights,
  });
}
