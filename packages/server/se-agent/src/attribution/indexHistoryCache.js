import logger from "@buydy/se-logger";

const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map();

function pointsOf(body, indexSymbol) {
  const markets = Array.isArray(body) ? body : body?.markets || (body?.marketCode ? [body] : []);
  for (const market of markets) {
    const indexes = Array.isArray(market?.indexes) ? market.indexes : [];
    const hit = indexes.find(
      (row) => row?.sourceSymbol === indexSymbol || row?.symbol === indexSymbol
    );
    if (hit && Array.isArray(hit.dailyPoints)) return hit.dailyPoints;
  }
  return null;
}

/**
 * Daily index points, cached for six hours. A failed read logs and returns null.
 *
 * @param {{ getIndexDailyPoints?: Function }} provider
 * @param {{ marketCode: string, indexSymbol: string }} query
 */
export async function readIndexHistory(provider, { marketCode, indexSymbol }) {
  const key = `${marketCode}|${indexSymbol}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.points;
  if (typeof provider?.getIndexDailyPoints !== "function") {
    logger.business("[agent] benchmarkHistoryReadFailed", {
      action: "benchmarkHistoryReadFailed",
      reason: "index_history_unreachable",
      marketCode,
      indexSymbol,
    });
    return null;
  }
  try {
    const body = await provider.getIndexDailyPoints({ marketCode, indexSymbol });
    const points = pointsOf(body, indexSymbol);
    if (!points) throw new Error("index_missing");
    cache.set(key, { at: Date.now(), points });
    return points;
  } catch {
    logger.business("[agent] benchmarkHistoryReadFailed", {
      action: "benchmarkHistoryReadFailed",
      reason: "index_history_unreachable",
      marketCode,
      indexSymbol,
    });
    return null;
  }
}

/** Test hook. */
export function clearIndexHistoryCache() {
  cache.clear();
}
