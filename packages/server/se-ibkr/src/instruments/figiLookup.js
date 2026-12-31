import logger from "@buydy/se-logger";

const URL = "https://api.openfigi.com/v3/mapping";
const TIMEOUT_MS = 8000;
const KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * Ticker and company name OpenFIGI holds for a FIGI, kept for a day. Only the public share ID is
 * sent. A failed read returns null and is not kept, so the buy waits and the next one asks again.
 *
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [deps]
 */
export function createFigiLookup({ fetchImpl = fetch, now = Date.now } = {}) {
  const saved = new Map();
  return async function lookupFigi(figi) {
    const id = String(figi || "")
      .trim()
      .toUpperCase();
    if (!/^BBG[A-Z0-9]{9}$/.test(id)) return null;
    const hit = saved.get(id);
    if (hit && now() - hit.at < KEEP_MS) return hit.record;
    try {
      const res = await fetchImpl(URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify([{ idType: "ID_BB_GLOBAL", idValue: id }]),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const row = (await res.json())?.[0]?.data?.[0];
      const record = row?.ticker && row?.name ? { ticker: row.ticker, name: row.name } : null;
      if (record) saved.set(id, { at: now(), record });
      return record;
    } catch (error) {
      logger.warn("[ibkr] FIGI lookup failed; the stock stays unverified", {
        action: "figiLookup",
        reason: "openfigi_unavailable",
        figi: id,
        error: error?.message || String(error),
      });
      return null;
    }
  };
}
