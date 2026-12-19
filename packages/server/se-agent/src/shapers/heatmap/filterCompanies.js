/** Runs the web heatmap's filter pipeline (universe, geography, keywords, ISIN, price, rules, view percentiles) for the agent. */
import {
  companyMatchesNameKeywords,
  companyPassesCountryIsoExclude,
  companyPassesCountryIsoInclude,
  companyPassesListingExchangeExclude,
  companyPassesNameKeywordExclude,
  companyPassesNameKeywordInclude,
  dedupeCompaniesByIsin,
  overlayViewLocalPercentiles,
} from "@buydy/iso-business-types";
import { passesPriceRangeFilters } from "./priceRangeFilter.js";
import { matchesFilterRule } from "./filterRule.js";

const hasItems = (list) => Array.isArray(list) && list.length > 0;

/** Spec defaults; like destructuring defaults, they replace only `undefined` keys. */
const SPEC_DEFAULTS = Object.freeze({
  sectors: null,
  industries: null,
  excludeListingExchanges: [],
  includeCountryIsos: [],
  excludeCountryIsos: [],
  includeNameKeywords: [],
  excludeNameKeywords: [],
  industryOrNameKeywords: false,
  dedupeByIsin: false,
  priceRangeFilters: {},
  filters: [],
  rankWithinView: false,
  visibleMetrics: [],
});

function readFilterSpec(filterSpec) {
  const spec = {};
  for (const [key, fallback] of Object.entries(SPEC_DEFAULTS)) {
    spec[key] = filterSpec[key] === undefined ? fallback : filterSpec[key];
  }
  return spec;
}

/** A sector match, or a name-keyword match, keeps the row. */
function bySector(rows, spec) {
  if (!hasItems(spec.sectors)) return rows;
  return rows.filter(
    (c) =>
      spec.sectors.includes(c.sector) || companyMatchesNameKeywords(c, spec.includeNameKeywords)
  );
}

/** Industry (optionally OR name keywords); without industries, the include keywords alone. */
function byIndustryOrKeywords(rows, spec) {
  const { industries, includeNameKeywords } = spec;
  if (spec.industryOrNameKeywords && hasItems(industries)) {
    return rows.filter(
      (c) => industries.includes(c.industry) || companyMatchesNameKeywords(c, includeNameKeywords)
    );
  }
  if (hasItems(industries)) return rows.filter((c) => industries.includes(c.industry));
  if (hasItems(includeNameKeywords)) {
    return rows.filter((c) => companyPassesNameKeywordInclude(c, includeNameKeywords));
  }
  return rows;
}

/** A stage that keeps rows passing `predicate(row, list)` when the spec list is non-empty. */
const whenListed = (key, predicate) => (rows, spec) =>
  hasItems(spec[key]) ? rows.filter((c) => predicate(c, spec[key])) : rows;

function byIsin(rows, spec) {
  return spec.dedupeByIsin ? dedupeCompaniesByIsin(rows) : rows;
}

function byPriceRange(rows, spec) {
  const ranges = spec.priceRangeFilters;
  if (!ranges || Object.keys(ranges).length === 0) return rows;
  return rows.filter((c) => passesPriceRangeFilters(c, ranges));
}

function byMetricRules(rows, spec) {
  if (!hasItems(spec.filters)) return rows;
  return rows.filter((c) => spec.filters.every((rule) => matchesFilterRule(c, rule)));
}

function withViewPercentiles(rows, spec) {
  if (!spec.rankWithinView || !hasItems(spec.visibleMetrics)) return rows;
  return overlayViewLocalPercentiles(rows, spec.visibleMetrics);
}

/** Stage order matches the web heatmap. */
const FILTER_STAGES = [
  bySector,
  byIndustryOrKeywords,
  whenListed("excludeNameKeywords", companyPassesNameKeywordExclude),
  whenListed("excludeListingExchanges", companyPassesListingExchangeExclude),
  whenListed("includeCountryIsos", companyPassesCountryIsoInclude),
  whenListed("excludeCountryIsos", companyPassesCountryIsoExclude),
  byIsin,
  byPriceRange,
  byMetricRules,
  withViewPercentiles,
];

/**
 * Applies the exact same universe, sector/industry, geography, keyword, ISIN deduplication,
 * price-band, metric rule, and view-local percentile rules as the Buydy web heatmap.
 *
 * @param {Array<Record<string, unknown>>} companies
 * @param {Object} [filterSpec]
 */
export function filterHeatmapCompaniesForAgent(companies = [], filterSpec = {}) {
  if (!Array.isArray(companies) || companies.length === 0) return [];
  const spec = readFilterSpec(filterSpec);
  return FILTER_STAGES.reduce((rows, stage) => stage(rows, spec), companies);
}
