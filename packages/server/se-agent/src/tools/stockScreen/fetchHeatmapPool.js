/**
 * Cap on heatmap pages per screen call: 10 x 4,000 rows covers the ~30.5k universe. Before the
 * stocks-api clamp and index (2026-12-09) each page cost ~42 s and most of the 384 MB container,
 * and back-to-back pages OOM-killed prod stocks-api 16 times; an offset page now takes ~4-6 s.
 * A walk cut short by the cap still says so in `poolPartial`.
 */
export const AGENT_SCREEN_MAX_PAGES = 10;

function positivePages(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : AGENT_SCREEN_MAX_PAGES;
}

/**
 * Fetch the screen pool in offset pages, at most `maxPages`
 * (default {@link AGENT_SCREEN_MAX_PAGES}). Offset, not the `after` cursor: the stocks-api index
 * serves an offset page in ~5 s and an `after` page in ~45 s. Duplicate symbols are kept once.
 *
 * @param {object} provider
 * @param {object} plan from buildScreenPlan
 * @param {{ maxPages?: number }} [options]
 * @returns {Promise<{ merged: object[], heatmap: object|null, universeTotal: number|null, poolPartial: object|null, pagesRead: number }>}
 */
export async function fetchHeatmapPool(provider, plan, options = {}) {
  const { groupBy, groupName, metrics, onlyComplete, completeMetrics, visibleMetrics } = plan;
  const maxPages = plan.fullPool ? positivePages(options.maxPages) : 1;
  const merged = [];
  const seenSymbols = new Set();
  let heatmap = null;
  let universeTotal = null;
  let offset = 0;
  let pagesRead = 0;
  let hasMore = false;
  for (let page = 0; page < maxPages; page += 1) {
    const remaining =
      page > 0 && Number.isFinite(universeTotal)
        ? Math.max(universeTotal - merged.length, 0)
        : plan.fetchLimit;
    if (page > 0 && remaining <= 0) break;
    const batchResult = await provider.screenStocksHeatmap({
      groupBy,
      groupName,
      metrics,
      completeMetrics: onlyComplete
        ? completeMetrics.length > 0
          ? completeMetrics
          : visibleMetrics
        : [],
      onlyComplete,
      limit: Math.min(page === 0 ? plan.fetchLimit : remaining, plan.fetchLimit),
      offset,
      countryIsos: plan.filterSpec.includeCountryIsos,
    });
    pagesRead += 1;
    heatmap = batchResult;
    const batch = Array.isArray(batchResult?.companies) ? batchResult.companies : [];
    const reported = Number(batchResult?.pagination?.total);
    if (Number.isFinite(reported)) universeTotal = reported;
    let added = 0;
    for (const company of batch) {
      const symbol = String(company?.symbol || "");
      if (!symbol || seenSymbols.has(symbol)) continue;
      seenSymbols.add(symbol);
      merged.push(company);
      added += 1;
    }
    hasMore = batchResult?.pagination?.hasMore === true;
    offset += batch.length;
    if (!hasMore || added === 0) break;
  }
  const partial =
    plan.fullPool && hasMore && (!Number.isFinite(universeTotal) || merged.length < universeTotal);
  return {
    merged,
    heatmap,
    universeTotal,
    pagesRead,
    poolPartial: partial
      ? {
          reason: "screen_page_cap",
          rowsRead: merged.length,
          universeTotal,
          note: `Ranked within the first ${pagesRead} page(s) only: the page cap cut the universe walk short.`,
        }
      : null,
  };
}
