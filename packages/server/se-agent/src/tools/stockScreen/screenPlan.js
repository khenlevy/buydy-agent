import {
  getMetricsMapByType,
  getStockHeatmapSystemViewFetchPlan,
  HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD,
  resolveSystemStockHeatmapViewId,
  STOCK_HEATMAP_SYSTEM_VIEWS_RAW,
} from "@buydy/iso-business-types";
import { AGENT_BREADTH_METRICS } from "../../shapers/agentScreenRank.js";
import { WALK_SCREEN_BAR_METRICS } from "../../decisions/screenTriage.js";
import { resolveHeatmapViewId } from "../../policy/updateTraderPolicy.js";

const VALID_METRICS_MAP = getMetricsMapByType();
const NON_METRIC_FILTER_FIELDS = ["symbol", "sector", "industry", "countryISO"];
const DEFAULT_LIMIT = 15;
const MAX_LIMIT = 25;
const FULL_POOL_FETCH_LIMIT = 4000;

/** Known catalog metric ids, trimmed, in first-seen order, without duplicates. */
export function sanitizeMetricIds(ids = []) {
  const out = [];
  for (const raw of ids) {
    const id = String(raw || "").trim();
    if (id && VALID_METRICS_MAP[id] && !out.includes(id)) out.push(id);
  }
  return out;
}

/** A one-off view: no viewId and at least one filter, band, group, metric or country. */
export function isCustomScreen(input) {
  if (typeof input?.viewId === "string" && input.viewId.trim()) return false;
  if (Array.isArray(input?.filters) && input.filters.length > 0) return true;
  if (input?.priceRangeFilters && Object.keys(input.priceRangeFilters).length > 0) return true;
  if (typeof input?.groupName === "string" && input.groupName.trim()) return true;
  if (Array.isArray(input?.metrics) && input.metrics.length > 0) return true;
  if (Array.isArray(input?.includeCountryIsos) && input.includeCountryIsos.length > 0) return true;
  return false;
}

export function clampLimit(limit) {
  const n = Number(limit);
  if (!Number.isFinite(n)) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(n), 1), MAX_LIMIT);
}

function customFilterSpec(input) {
  return {
    sectors: null,
    industries: null,
    excludeListingExchanges: input.excludeListingExchanges || [],
    includeCountryIsos: input.includeCountryIsos || [],
    excludeCountryIsos: [],
    includeNameKeywords: input.includeNameKeywords || [],
    excludeNameKeywords: [],
    industryOrNameKeywords: false,
    dedupeByIsin: input.dedupeByIsin === true,
    priceRangeFilters: input.priceRangeFilters || {},
    filters: Array.isArray(input.filters) ? input.filters : [],
    rankWithinView: false,
    visibleMetrics: [],
  };
}

/** A built-in view's filters. Caller overrides win where the view allows them; countries never. */
function viewFilterSpec(input, raw, visibleMetrics) {
  return {
    sectors: raw.sectors || null,
    industries: raw.industries || null,
    excludeListingExchanges: input.excludeListingExchanges?.length
      ? input.excludeListingExchanges
      : raw.excludeListingExchanges || [],
    includeCountryIsos: raw.includeCountryIsos || [],
    excludeCountryIsos: raw.excludeCountryIsos || [],
    includeNameKeywords: input.includeNameKeywords?.length
      ? input.includeNameKeywords
      : raw.includeNameKeywords || [],
    excludeNameKeywords: raw.excludeNameKeywords || [],
    industryOrNameKeywords: raw.industryOrNameKeywords === true,
    dedupeByIsin:
      input.dedupeByIsin !== undefined ? Boolean(input.dedupeByIsin) : raw.dedupeByIsin === true,
    priceRangeFilters:
      input.priceRangeFilters && Object.keys(input.priceRangeFilters).length > 0
        ? input.priceRangeFilters
        : raw.priceRangeFilters || {},
    filters:
      Array.isArray(input.filters) && input.filters.length > 0
        ? input.filters
        : (raw.filters || []).filter((rule) => rule?.field !== "ValuationDCF_Upside"),
    rankWithinView: raw.rankWithinView === true,
    visibleMetrics,
  };
}

/** Overlay a resolved built-in view (fetch plan, columns, group, filters) onto the plan. */
function applySystemView(plan, input, resolvedId) {
  plan.canonicalViewId = resolvedId;
  const raw = STOCK_HEATMAP_SYSTEM_VIEWS_RAW[resolvedId];
  const fetchPlan = getStockHeatmapSystemViewFetchPlan([], resolvedId);
  if (fetchPlan) {
    plan.metrics = [...fetchPlan.fetchMetrics];
    plan.completeMetrics = [...(fetchPlan.completeMetrics || [])];
  }
  if (!raw) return;
  plan.viewName = raw.name || null;
  plan.visibleMetrics = Array.isArray(raw.columns) ? [...raw.columns] : plan.visibleMetrics;
  plan.groupBy = input.groupBy || raw.groupBy || plan.groupBy;
  if (!plan.groupName && Array.isArray(raw.sectors) && raw.sectors.length === 1) {
    plan.groupName = raw.sectors[0];
  }
  plan.filterSpec = viewFilterSpec(input, raw, plan.visibleMetrics);
}

/** Every metric a filter or price band reads, plus the buy-bar and (when ranking) breadth metrics. */
function fetchMetricIds(metrics, filterSpec, rank) {
  const extraFetchSet = new Set(metrics);
  for (const rule of filterSpec.filters) {
    if (
      rule?.field &&
      VALID_METRICS_MAP[rule.field] &&
      !NON_METRIC_FILTER_FIELDS.includes(rule.field)
    ) {
      extraFetchSet.add(rule.field);
    }
  }
  for (const period of Object.keys(filterSpec.priceRangeFilters || {})) {
    const priceKey = HEATMAP_PRICE_FILTER_METRIC_BY_PERIOD[period];
    if (priceKey) extraFetchSet.add(priceKey);
  }
  const out = sanitizeMetricIds([...extraFetchSet]);
  const required =
    rank !== false
      ? [...WALK_SCREEN_BAR_METRICS, ...AGENT_BREADTH_METRICS]
      : [...WALK_SCREEN_BAR_METRICS];
  for (const id of required) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function needsFullPool(input, plan) {
  const { filterSpec } = plan;
  return (
    input.rank !== false ||
    Boolean(plan.canonicalViewId) ||
    filterSpec.filters.length > 0 ||
    Object.keys(filterSpec.priceRangeFilters).length > 0 ||
    filterSpec.includeCountryIsos.length > 0 ||
    filterSpec.excludeListingExchanges.length > 0 ||
    filterSpec.includeNameKeywords.length > 0 ||
    filterSpec.dedupeByIsin
  );
}

/**
 * Everything one screen call needs before it fetches: view, group, metrics, filters and paging.
 *
 * @param {object} input tool input
 * @param {object} [context] execution context (reads `traderPolicy`)
 */
export function buildScreenPlan(input, context) {
  const limit = clampLimit(input.limit);
  const requestedViewId = isCustomScreen(input)
    ? null
    : resolveHeatmapViewId({
        requestedViewId: input.viewId,
        traderPolicy: context?.traderPolicy,
      });
  const metrics = sanitizeMetricIds(Array.isArray(input.metrics) ? input.metrics : []);
  const plan = {
    limit,
    offset: Math.max(Number(input.offset) || 0, 0),
    groupBy: input.groupBy || "sector",
    groupName: input.groupName || undefined,
    metrics,
    completeMetrics: [],
    visibleMetrics: [...metrics],
    onlyComplete: input.onlyComplete === true,
    canonicalViewId: null,
    viewName: null,
    filterSpec: customFilterSpec(input),
  };
  const resolvedId = requestedViewId ? resolveSystemStockHeatmapViewId(requestedViewId) : null;
  if (resolvedId) applySystemView(plan, input, resolvedId);

  plan.metrics = fetchMetricIds(plan.metrics, plan.filterSpec, input.rank);
  plan.visibleMetrics = sanitizeMetricIds(plan.visibleMetrics);
  if (plan.visibleMetrics.length === 0) {
    plan.visibleMetrics = [...plan.metrics];
  }
  plan.fullPool = needsFullPool(input, plan);
  plan.fetchLimit = plan.fullPool ? FULL_POOL_FETCH_LIMIT : limit;
  return plan;
}
