/**
 * Stock heatmap paging, shared by the API (cap), the dashboard and the trading agent (loop).
 *
 * One heatmap page of ~20 metrics for 26k companies needs more than the API container's
 * 384 MB: prod OOM-killed stocks-api 16 times on 2026-12-09 while the agent and the
 * dashboard asked for "everything after the first page" in one request. Pages are capped
 * on the server and every client walks the symbol cursor instead.
 */

/** Largest page the API serves. A larger `limit` is clamped; `hasMore` tells the client to continue. */
export const HEATMAP_MAX_PAGE_LIMIT = 4000;

/**
 * Walk keyset pages (`after` = last symbol of the previous page) until the API says there is
 * no more, the total is reached, a page adds nothing, `maxRows` rows are held, or
 * `maxPages` pages were read.
 *
 * @param {{
 *   fetchPage: (page: { limit: number, offset: 0, after: string }) => Promise<{ companies?: object[], pagination?: { total?: number, hasMore?: boolean } }>,
 *   firstLimit?: number,
 *   maxRows?: number,
 *   maxPages?: number,
 *   pageSize?: number,
 * }} opts
 * @returns {Promise<{ companies: object[], first: object|null, total: number|null, last: object|null, pages: number }>}
 */
export async function fetchHeatmapCursorPages({
  fetchPage,
  firstLimit = HEATMAP_MAX_PAGE_LIMIT,
  maxRows = Infinity,
  maxPages = Infinity,
  pageSize = HEATMAP_MAX_PAGE_LIMIT,
}) {
  const companies = [];
  const seen = new Set();
  let first = null;
  let last = null;
  let total = null;
  let after = '';
  let pages = 0;
  while (pages < maxPages) {
    const want = pages === 0 ? firstLimit : pageSize;
    const room = Number.isFinite(total)
      ? Math.min(total, maxRows) - companies.length
      : maxRows - companies.length;
    const limit = Math.max(0, Math.min(want, room, HEATMAP_MAX_PAGE_LIMIT));
    if (limit <= 0) break;
    const result = await fetchPage({ limit, offset: 0, after });
    pages += 1;
    last = result ?? null;
    if (pages === 1) first = last;
    const reported = Number(result?.pagination?.total);
    if (Number.isFinite(reported)) total = reported;
    const batch = Array.isArray(result?.companies) ? result.companies : [];
    let added = 0;
    for (const company of batch) {
      const symbol = String(company?.symbol || '');
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      companies.push(company);
      added += 1;
    }
    after = batch[batch.length - 1]?.symbol || '';
    if (result?.pagination?.hasMore !== true || added === 0 || !after) break;
  }
  return { companies, first, total, last, pages };
}
