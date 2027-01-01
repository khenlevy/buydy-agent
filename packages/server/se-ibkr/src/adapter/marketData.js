import { sleepMs } from "../shared/sleepMs.js";
import {
  SNAPSHOT_FIELD_ASK,
  SNAPSHOT_FIELD_AVAILABILITY,
  SNAPSHOT_FIELD_BID,
  SNAPSHOT_FIELD_LAST,
  parseIbkrSnapshotField,
} from "../safety/marketSnapshot.js";

const SNAPSHOT_FIELDS = [
  SNAPSHOT_FIELD_LAST,
  SNAPSHOT_FIELD_BID,
  SNAPSHOT_FIELD_ASK,
  SNAPSHOT_FIELD_AVAILABILITY,
].join(",");
const SNAPSHOT_CACHE_TTL_MS = 15_000;
const SNAPSHOT_ATTEMPTS = 3;
const SNAPSHOT_RETRY_DELAY_MS = 1_800;

function positiveConid(conid) {
  const numConid = Number(conid);
  return Number.isFinite(numConid) && numConid > 0 ? numConid : null;
}

/** True when the row carries a last, bid or ask price, or a halted last trade. */
export function snapshotHasUsableQuote(row) {
  if (!row || typeof row !== "object") return false;
  const last = parseIbkrSnapshotField(row[SNAPSHOT_FIELD_LAST]);
  return Boolean(
    last.price ||
      parseIbkrSnapshotField(row[SNAPSHOT_FIELD_BID]).price ||
      parseIbkrSnapshotField(row[SNAPSHOT_FIELD_ASK]).price ||
      last.halted
  );
}

/**
 * Contract rules and quote snapshots. Both are skipped (null) with a custom fetch, so
 * tests never depend on them.
 *
 * @param {{ requestIbkr: Function, usingCustomFetch: boolean, nowMs: () => number }} deps
 */
export function createMarketDataReader({ requestIbkr, usingCustomFetch, nowMs }) {
  /** @type {Map<string, object>} */
  const contractRulesCache = new Map();
  /** @type {Map<number, { at: number, row: object }>} */
  const snapshotCache = new Map();

  /** `/iserver/contract/{conid}/info-and-rules`, cached per conid+side. Null on any failure. */
  async function fetchContractInfo(conid, isBuy = true) {
    const numConid = positiveConid(conid);
    if (numConid == null) return null;
    const key = `${numConid}:${isBuy ? "BUY" : "SELL"}`;
    if (contractRulesCache.has(key)) {
      return contractRulesCache.get(key);
    }
    if (usingCustomFetch) return null;
    try {
      const info = await requestIbkr(
        `/iserver/contract/${encodeURIComponent(String(numConid))}/info-and-rules?isBuy=${isBuy ? "true" : "false"}`,
        { method: "GET" },
        { isOrderAction: true }
      );
      if (info && typeof info === "object" && info.rules) {
        contractRulesCache.set(key, info);
        return info;
      }
      return null;
    } catch {
      // Missing rules fall back to default lot/tick handling in alignOrderToContractRules.
      return null;
    }
  }

  function cachedUsableSnapshot(numConid) {
    const cached = snapshotCache.get(numConid);
    if (
      cached &&
      nowMs() - cached.at < SNAPSHOT_CACHE_TTL_MS &&
      snapshotHasUsableQuote(cached.row)
    ) {
      return cached.row;
    }
    return null;
  }

  /**
   * Warms IBKR's `/iserver/marketdata/snapshot` quote stream for `conid` (which returns
   * empty fields on the initial subscription call and populates delayed/live fields ~1.5–3s later). `fresh` skips the 15-second cache.
   */
  async function warmMarketSnapshot(conid, { isOrderAction = true, fresh = false } = {}) {
    const numConid = positiveConid(conid);
    if (numConid == null || usingCustomFetch) return null;
    const cachedRow = fresh ? null : cachedUsableSnapshot(numConid);
    if (cachedRow) return cachedRow;
    const snapPath = `/iserver/marketdata/snapshot?conids=${encodeURIComponent(String(numConid))}&fields=${SNAPSHOT_FIELDS}`;
    let latestRow = null;
    for (let attempt = 0; attempt < SNAPSHOT_ATTEMPTS; attempt += 1) {
      if (attempt > 0) {
        await sleepMs(SNAPSHOT_RETRY_DELAY_MS);
      }
      try {
        const list = await requestIbkr(snapPath, { method: "GET" }, { isOrderAction });
        const row = Array.isArray(list)
          ? list.find((item) => Number(item?.conid) === numConid) || list[0]
          : null;
        if (row && typeof row === "object") {
          latestRow = row;
          if (snapshotHasUsableQuote(row)) {
            snapshotCache.set(numConid, { at: nowMs(), row });
            return row;
          }
        }
      } catch {
        // No retry after a gateway error (zero-force-retry); use the last row seen, if any.
        break;
      }
    }
    if (latestRow) {
      snapshotCache.set(numConid, { at: nowMs(), row: latestRow });
    }
    return latestRow;
  }

  return { fetchContractInfo, warmMarketSnapshot };
}
