import { fetchOpenMarketBuyRows, screenReuseFloor } from "@buydy/se-agent";

/**
 * The open-market walk, kept across cycles. One walk reads the whole universe (about 60 s), and
 * each cycle used to start with a new one. The rows are research leads only: buys come from the
 * board and re-read their own price. Reused up to 30 minutes, and never across a market opening.
 *
 * @param {typeof fetchOpenMarketBuyRows} [fetchRows]
 */
export function createMarketWalkCache(fetchRows = fetchOpenMarketBuyRows) {
  let saved = null;
  return async function readWalk(provider, { now = new Date(), avoidSymbols = [] } = {}) {
    const avoidKey = [...avoidSymbols].map(String).sort().join(",");
    const reusable =
      saved && saved.avoidKey === avoidKey && saved.at >= screenReuseFloor(now).getTime();
    if (reusable) return saved.rows;
    const rows = await fetchRows(provider, { now, avoidSymbols });
    // An empty walk can be a capped or failed read: ask again next time.
    saved = Array.isArray(rows) && rows.length ? { at: now.getTime(), avoidKey, rows } : null;
    return rows;
  };
}

export const readMarketWalk = createMarketWalkCache();
