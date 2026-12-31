import {
  attachPrecomputedInputs,
  buyInputGaps,
  fetchPreopenShortlist,
  groupPreopenShortlist,
  marketsOpeningWithin,
  PREOPEN_SHORTLIST_SIZE,
  recordInstrumentMiss,
} from "@buydy/se-agent";
import { appendBuyRefusal } from "./buyRefusalFile.js";
import { readPreopenCache, writePreopenCache } from "./preopenBuyCacheFile.js";

const KEEP_MS = 6 * 60 * 60 * 1000;
const OPEN_BUCKET_MS = 5 * 60 * 1000;
const PREOPEN_CACHE_SCHEMA_VERSION = 2;
const PREOPEN_CANDIDATE_POOL_SIZE = 15;

/**
 * Snap an `opensAt` timestamp (`now + ceilMinutes * 60_000`) to its exact 5-minute
 * session-open mark (`:00`, `:15`, `:30`, `:45`) so millisecond drift never misses cache.
 *
 * @param {Date|string|number|null|undefined} value
 */
export function snapOpensAtIso(value) {
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value || ""));
  if (!Number.isFinite(ms)) return String(value || "");
  return new Date(Math.round(ms / OPEN_BUCKET_MS) * OPEN_BUCKET_MS).toISOString();
}

/**
 * @param {{ exchange?: string, opensAt?: Date|string }} entry
 */
function prepKey(entry) {
  const exchange = String(entry?.exchange || "")
    .trim()
    .toUpperCase();
  return `${exchange}:${snapOpensAtIso(entry?.opensAt)}`;
}

/**
 * True when every upcoming open is already in the prepared entries.
 *
 * @param {object[]} entries
 * @param {object[]} upcoming
 */
export function prepCacheCovers(entries, upcoming) {
  const covered = new Set((Array.isArray(entries) ? entries : []).map(prepKey));
  return (Array.isArray(upcoming) ? upcoming : []).every((market) => covered.has(prepKey(market)));
}

function dedupeLiveEntries(entries, now) {
  const byKey = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry?.schemaVersion !== PREOPEN_CACHE_SCHEMA_VERSION) continue;
    const opens = Date.parse(entry?.opensAt || "");
    if (!Number.isFinite(opens) || opens <= now.getTime() - KEEP_MS) continue;
    const normalized = { ...entry, opensAt: snapOpensAtIso(entry.opensAt) };
    byKey.set(prepKey(normalized), normalized);
  }
  return [...byKey.values()];
}

/**
 * Return the prepared entries. Fetch only when an opening market is not covered.
 *
 * @param {{ now?: Date, entries?: object[], upcoming?: object[], provider?: object, avoidSymbols?: Iterable<string>, log?: { business?: Function } }} [options]
 */
export async function preparedMarkets(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const entries = Array.isArray(options.entries) ? options.entries : [];
  const upcoming = Array.isArray(options.upcoming) ? options.upcoming : marketsOpeningWithin(now);
  if (prepCacheCovers(entries, upcoming) && (entries.length > 0 || upcoming.length === 0)) {
    return entries;
  }
  return prepareUpcomingOpenMarkets({
    provider: options.provider,
    now,
    avoidSymbols: options.avoidSymbols,
    log: options.log,
  });
}

/**
 * Cache a strict top-performer preset for each market opening within 60 minutes.
 * One Buydy heatmap call per market. Does not place orders.
 *
 * @param {{ provider?: object, now?: Date, avoidSymbols?: Iterable<string>, log?: { business?: Function } }} [options]
 */
export async function prepareUpcomingOpenMarkets(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const upcoming = marketsOpeningWithin(now);
  const cache = readPreopenCache();
  const live = dedupeLiveEntries(cache.entries, now);
  if (!upcoming.length || !options.provider) {
    writePreopenCache({ scannedAt: now.toISOString(), entries: live });
    return live;
  }
  const fresh = new Set(live.map(prepKey));
  const missing = upcoming.filter((market) => !fresh.has(prepKey(market)));
  if (!missing.length) {
    writePreopenCache({ scannedAt: now.toISOString(), entries: live });
    return live;
  }

  const rows = await attachPrecomputedInputs(
    options.provider,
    await fetchPreopenShortlist(options.provider, {
      now,
      avoidSymbols: options.avoidSymbols,
      markets: missing,
      shortlistSize: PREOPEN_CANDIDATE_POOL_SIZE,
    })
  );
  await logPreopenGaps(rows);
  const placeableRows = rows.filter((row) => buyInputGaps(row.decisionInputs).length === 0);
  const grouped = new Map(
    groupPreopenShortlist(placeableRows, now).map((entry) => [entry.exchange, entry])
  );
  const entries = [...live];
  for (const market of missing) {
    const found = grouped.get(market.exchange);
    const topRows = (found?.rows || []).slice(0, PREOPEN_SHORTLIST_SIZE);
    const entry = {
      schemaVersion: PREOPEN_CACHE_SCHEMA_VERSION,
      exchange: market.exchange,
      opensAt: snapOpensAtIso(market.opensAt),
      preparedAt: now.toISOString(),
      symbols: topRows.map((row) => row.symbol),
      rows: topRows,
    };
    entries.push(entry);
    options.log?.business?.("[app-agent-cron] preopen-shortlist", {
      exchange: market.exchange,
      opensAt: entry.opensAt,
      count: entry.symbols.length,
      symbols: entry.symbols,
    });
  }
  writePreopenCache({ scannedAt: now.toISOString(), entries });
  return entries;
}

/**
 * @param {object} provider
 * @param {Array<object>} rows
 */
async function logPreopenGaps(rows) {
  for (const row of rows || []) {
    const reasons = buyInputGaps(row.decisionInputs);
    if (!reasons.length) continue;
    try {
      appendBuyRefusal({
        symbol: row.symbol,
        placed: false,
        reason: "preopen_data_gap",
        reasons,
        inputs: row.decisionInputs,
      });
      if (reasons.includes("isin_unresolved")) {
        recordInstrumentMiss({
          symbol: row.symbol,
          reason: "isin_unresolved",
          inputs: row.decisionInputs,
        });
      }
    } catch {
      /* refusal log is best-effort */
    }
  }
}
