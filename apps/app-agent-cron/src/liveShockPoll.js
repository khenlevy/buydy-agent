import {
  evaluateLiveShock,
  hasOpenStockExchange,
  passesNearBarWatch,
  symbolExchangeSession,
} from "@buydy/se-agent";
import { openExchangesByClose } from "@buydy/iso-opening-hours";
import logger from "@buydy/se-logger";
import { indexExchangeKeys } from "./opportunityIndex.js";

const GAP_MS = 5 * 60 * 1000;
const POLL_BUDGET_MS = 45_000;
/** A shock mark older than this is dropped: the next poll must confirm it. */
export const SHOCK_MARK_TTL_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

let lastPollAt = 0;
/** symbol → the last promotion this agent measured. Kept in memory, never in shared data. */
const marks = new Map();

export function resetLiveShockPollClock() {
  lastPollAt = 0;
  marks.clear();
}

function symbolOpen(symbol, now) {
  const session = symbolExchangeSession(symbol, now);
  return session.known === true && session.isOpen === true;
}

/** Index keys of every venue open now. */
function openExchangeKeys(now) {
  return [...new Set(openExchangesByClose(now).flatMap(indexExchangeKeys))];
}

/**
 * One live-price check, at most every five minutes, only while a stock exchange is open and the
 * broker session is ready. The watchlist comes from the Buydy API; prices come from the agent's
 * own broker. A promotion is kept here and laid over the index by `applyLiveShockMarks`.
 *
 * @param {{ now?: Date, market?: { readShockWatch?: Function, getCompanyDisclosures?: Function }, broker?: object, sessionReady?: boolean }} input
 */
export async function maybePollLiveShock({
  now = new Date(),
  market,
  broker,
  sessionReady = false,
} = {}) {
  if (
    !sessionReady ||
    typeof market?.readShockWatch !== "function" ||
    typeof broker?.readLastPrice !== "function"
  ) {
    return { skipped: "not-ready", promoted: 0, cleared: 0 };
  }
  if (!hasOpenStockExchange(now)) return { skipped: "closed", promoted: 0, cleared: 0 };
  if (now.getTime() - lastPollAt < GAP_MS) return { skipped: "cadence", promoted: 0, cleared: 0 };
  lastPollAt = now.getTime();
  return pollLiveShock({ now, market, broker });
}

async function liveQuote(broker, row) {
  if (typeof broker.resolveInstrumentConid !== "function") return null;
  const resolved = await broker.resolveInstrumentConid(row.symbol, {
    isin: row.isin,
    currency: row.currency,
  });
  if (!resolved?.conid) return null;
  return broker.readLastPrice(resolved.conid);
}

/** Filings in the last day, or null when the API cannot count them. */
async function filingsLastDay(market, symbol, now) {
  if (typeof market.getCompanyDisclosures !== "function") return null;
  const read = await market.getCompanyDisclosures({
    symbol,
    publishedAfter: new Date(now.getTime() - DAY_MS).toISOString(),
    limit: 1,
  });
  return read?.error ? null : (read?.publishedAfterCount ?? null);
}

export async function pollLiveShock({ now = new Date(), market, broker }) {
  const rows = await market.readShockWatch(openExchangeKeys(now));
  const deadline = Date.now() + POLL_BUDGET_MS;
  let promoted = 0;
  let cleared = 0;
  let quoteFailures = 0;
  let checked = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (Date.now() > deadline) break;
    const symbol = String(row?.symbol || "").toUpperCase();
    if (!symbol || !symbolOpen(symbol, now) || !passesNearBarWatch(row)) continue;
    let livePrice = null;
    try {
      livePrice = await liveQuote(broker, { ...row, symbol });
    } catch (err) {
      quoteFailures += 1;
      logger.warn("[agent] live-shock quote failed", {
        action: "liveShockQuoteFailed",
        reason: "broker_quote_failed",
        symbol,
        error: err?.message || String(err),
      });
      continue;
    }
    if (livePrice == null) continue;
    checked += 1;
    const result = evaluateLiveShock({ ...row, livePrice });
    if (!result) continue;
    if (result.promote) {
      marks.set(symbol, {
        extremeDailyShock: true,
        dailyAtrShock: result.dailyAtrShock,
        liveDcfUpside: result.liveDcfUpside,
        disclosuresLast24h: await filingsLastDay(market, symbol, now).catch(() => null),
        livePriceAsOf: now.toISOString(),
      });
      promoted += 1;
      logger.business("[agent] live shock promoted", {
        action: "liveShockPromoted",
        reason: "atr_shock_with_dcf_upside",
        symbol,
        dailyAtrShock: result.dailyAtrShock,
        liveDcfUpside: result.liveDcfUpside,
      });
    } else if (marks.delete(symbol)) {
      cleared += 1;
    }
  }
  return {
    promoted,
    cleared,
    watched: rows?.length || 0,
    checked,
    quoteFailures,
  };
}

/**
 * Lay this agent's live shock marks over the loaded index: a marked stock clears the buy bar and
 * goes first in the walk. Only rows already in the index are touched, and stale marks are dropped.
 *
 * @param {object[]} indexDocs
 * @param {Date} [now]
 */
export function applyLiveShockMarks(indexDocs, now = new Date()) {
  const docs = Array.isArray(indexDocs) ? indexDocs : [];
  for (const [symbol, mark] of marks) {
    if (now.getTime() - Date.parse(mark.livePriceAsOf) > SHOCK_MARK_TTL_MS) marks.delete(symbol);
  }
  if (!marks.size) return docs;
  return docs.map((doc) => {
    const mark = doc?.assetType === "STOCK" && marks.get(String(doc.symbol || "").toUpperCase());
    return mark ? { ...doc, ...mark, buyBarEligible: true, priorityOverride: 1 } : doc;
  });
}
