/** Index labels that imply a broad major benchmark (used before `major-index` is relabeled). */
export const MAJOR_INDEX_PROXY_LABEL_IDS = Object.freeze([
  "sp-500",
  "nasdaq-100",
  "nasdaq-composite",
  "dow-jones",
  "russell-2000",
  "russell-1000",
  "russell-3000",
  "msci-world",
  "msci-acwi",
  "msci-em",
  "msci-eafe",
  "ftse-100",
  "dax",
  "nikkei",
  "stoxx-600",
  "crsp-total-market",
  "total-stock-market",
  "msci-usa",
  "msci-india",
  "msci-china",
]);

/**
 * Whether an ETF counts as a major index benchmark for screener label filters.
 *
 * @param {string[] | null | undefined} computedLabels
 * @param {{ isMajorIndexLike?: boolean } | null | undefined} [catalogEntry]
 * @param {Record<string, unknown>} [ctx] optional match context for name/index heuristics
 */
export function etfQualifiesAsMajorIndex(computedLabels, catalogEntry, ctx) {
  if (catalogEntry?.isMajorIndexLike === true) {
    return true;
  }
  const set = new Set(Array.isArray(computedLabels) ? computedLabels : []);
  if (set.has("major-index")) {
    return true;
  }
  if (MAJOR_INDEX_PROXY_LABEL_IDS.some((id) => set.has(id))) {
    return true;
  }
  if (ctx && matchesMajorIndexLike(ctx)) {
    return true;
  }
  return false;
}

/**
 * Detect broad major benchmark index ETFs (S&P, Nasdaq, Russell, Dow, MSCI country,
 * FTSE, STOXX, DAX, CAC, Nikkei, TOPIX, Hang Seng, Sensex, ASX, TSX, etc.).
 *
 * @param {Record<string, unknown>} ctx from buildEtfMatchContext
 */
export function matchesMajorIndexLike(ctx) {
  const indexName = String(ctx.etfIndexName || "");
  const name = String(ctx.name || "");
  const category = String(ctx.etfCategory || "");
  const text = `${name} ${indexName} ${category}`.trim();
  if (!text) {
    return false;
  }

  const lower = text.toLowerCase();

  if (
    /\b(sector|industry|thematic|single\s+stock|single\s+name)\b/.test(lower) &&
    !/\b(msci|ftse|nikkei|dax|hang\s+seng|sensex|nifty|asx|tsx)\b/.test(lower)
  ) {
    return false;
  }

  const patterns = [
    /\bs\s*&\s*p\s*(500|400|600|midcap|smallcap|total\s+market)\b/i,
    /\bsp\s*500\b/i,
    /\bnasdaq[\s-]?(100|composite|200)\b/i,
    /\brussell\s*(1000|2000|3000|midcap)\b/i,
    /\bdow\s*jones\b|\bdjia\b/i,
    /\bmsci\s+(world|acwi|eafe|emerging|usa|europe|japan|china|india|pacific|uk|canada|australia|em)\b/i,
    /\bftse\s*(100|250|all[\s-]?share|developed|emerging)\b/i,
    /\bstoxx\s*(600|50|europe)\b/i,
    /\bdax\b/i,
    /\bcac\s*40\b/i,
    /\bnikkei\s*(225|400)?\b/i,
    /\btopix\b/i,
    /\bhang\s*seng\b/i,
    /\bsensex\b|\bnifty\s*(50|100|500)\b/i,
    /\basx\s*200\b/i,
    /\btsx\s*(composite|60)\b/i,
    /\bcrsp\b/i,
    /\btotal\s+(stock\s+)?market\s+index\b/i,
    /\bwide\s+market\b/i,
    /\ball\s+cap\s+index\b/i,
    /\bworld\s+index\b/i,
    /\bglobal\s+index\b/i,
  ];

  if (patterns.some((pattern) => pattern.test(text))) {
    return true;
  }

  if (
    /\b(large blend|large cap blend|total market|broad market|world equity|global equity)\b/i.test(
      category
    )
  ) {
    return /\b(index|total market|broad|composite|all cap|all-cap|benchmark)\b/i.test(text);
  }

  return false;
}
