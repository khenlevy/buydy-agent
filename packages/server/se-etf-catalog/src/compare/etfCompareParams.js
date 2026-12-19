/**
 * Query parsing for ETF side-by-side compare. Pure: no DB, no Express.
 */
import { ETF_US_LISTED_UNIVERSE } from "../constants.js";
import {
  ETF_COMPARE_DEFAULT_METRIC_IDS,
  ETF_COMPARE_MAX_METRICS,
  isEtfCompareMetricId,
} from "./etfCompareMetrics.js";
import { normalizeEtfCompareAnchor } from "./etfCompareAnchors.js";

export const ETF_COMPARE_MAX_ETFS = 6;
export const ETF_COMPARE_SEARCH_LIMIT = 8;
export const ETF_COMPARE_SYMBOL_SUFFIX = ".US";

/** US-listed ETFs only, so every symbol carries the `.US` suffix in storage. */
export const ETF_COMPARE_UNIVERSE = ETF_US_LISTED_UNIVERSE;

/**
 * "voo", "VOO", "VOO.US" -> "VOO.US". Null for anything that is not a ticker.
 * @param {unknown} raw
 */
export function normalizeEtfCompareSymbol(raw) {
  const s = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\.US$/, "");
  if (!/^[A-Z0-9][A-Z0-9.-]{0,9}$/.test(s)) return null;
  return `${s}${ETF_COMPARE_SYMBOL_SUFFIX}`;
}

/** "VOO.US" -> "VOO" for display and URLs. */
export function etfCompareTicker(symbol) {
  return String(symbol || "").replace(/\.US$/, "");
}

function splitList(raw) {
  if (Array.isArray(raw)) return raw.flatMap((v) => splitList(v));
  return String(raw ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

/** @param {unknown} raw */
export function parseEtfCompareSymbols(raw) {
  const out = [];
  for (const item of splitList(raw)) {
    const symbol = normalizeEtfCompareSymbol(item);
    if (symbol && !out.includes(symbol)) out.push(symbol);
    if (out.length >= ETF_COMPARE_MAX_ETFS) break;
  }
  return out;
}

/** @param {unknown} raw */
export function parseEtfCompareMetricIds(raw) {
  const out = [];
  for (const id of splitList(raw)) {
    if (isEtfCompareMetricId(id) && !out.includes(id)) out.push(id);
    if (out.length >= ETF_COMPARE_MAX_METRICS) break;
  }
  return out.length ? out : [...ETF_COMPARE_DEFAULT_METRIC_IDS];
}

/**
 * @param {{ symbols?: unknown, etfs?: unknown, metrics?: unknown, anchor?: unknown }} query
 */
export function parseEtfCompareParams(query = {}) {
  return {
    symbols: parseEtfCompareSymbols(query.symbols ?? query.etfs),
    uiMetricIds: parseEtfCompareMetricIds(query.metrics),
    anchor: normalizeEtfCompareAnchor(query.anchor == null ? null : String(query.anchor)),
  };
}

/** Search text: letters, digits, spaces, dots and dashes, max 40 chars. */
export function parseEtfCompareSearchQuery(raw) {
  const q = String(raw ?? "")
    .trim()
    .slice(0, 40);
  return /^[\w .&-]+$/.test(q) ? q : "";
}
