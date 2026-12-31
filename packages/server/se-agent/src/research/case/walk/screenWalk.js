import { openExchangesByClose } from "@buydy/iso-opening-hours";
import {
  buyBarPreGate,
  isIbkrUnlistedLine,
  stratifiedIndexQueue,
  stratifiedTriage,
} from "@buydy/se-agent-gateway";
import { contractCooldownSymbols } from "../../../decisions/contractCooldown.js";
import { saleCooldownSymbols } from "../../../decisions/postSaleCooldown.js";
import { isVenueCooled, venueCooldownExchanges } from "../../../decisions/venueCooldown.js";
import { openExchangeBatch, openExchangeWaves } from "../../openExchangeBatch.js";
import {
  asExcludeSet,
  splitBySession,
  uniqueSymbols,
  upperSymbol,
  upperSymbolSet,
} from "../symbols.js";
import {
  hasOpenStockExchange,
  orderedScreenSymbols,
  orderSymbolsForTrade,
  WEEKEND_READY_PER_MARKET,
  weekendReadyQueue,
} from "./sessionOrder.js";
import { docExchange, stagedClosedIndexSymbols } from "./stagedIndex.js";

const MAX_BUYS_PER_DAY = 12;
/** Used when the caller has no budget to read the cap from. */
const DEFAULT_MAX_DEPLOYED_PCT = 86.25;

/** No new buy names once the day's buys or the deployed share hit their caps. */
export function buyDiscoveryClosed(options = {}) {
  return (
    Number(options.buysToday) >= MAX_BUYS_PER_DAY ||
    Number(options.deployedPct) >= (Number(options.maxDeployedPct) || DEFAULT_MAX_DEPLOYED_PCT)
  );
}

function filledExchangeSet(options = {}) {
  const raw = options.filledExchanges;
  if (raw instanceof Set) return raw;
  return new Set((Array.isArray(raw) ? raw : []).map((item) => String(item || "").toUpperCase()));
}

function symbolExchangeSuffix(symbol) {
  const text = String(symbol || "");
  const dot = text.lastIndexOf(".");
  if (dot < 0 || dot === text.length - 1) return "";
  return text.slice(dot + 1).toUpperCase();
}

function excludeOption(options) {
  return options.exclude instanceof Set ? options.exclude : new Set();
}

/** Index docs, minus names still in their post-sale cooldown. */
function indexWalkSymbols(indexDocs, now, options) {
  if (buyDiscoveryClosed(options)) return [];
  const openVenues = openExchangesByClose(now);
  if (!openVenues.length) return stagedClosedIndexSymbols(indexDocs, now);
  const filled = filledExchangeSet(options);
  const venue = openVenues.find((row) => {
    const exchange = String(row.exchange || "").toUpperCase();
    const code = String(row.exchangeCode || "").toUpperCase();
    return !filled.has(exchange) && !filled.has(code);
  });
  if (!venue) return [];
  const queued = stratifiedIndexQueue({
    docs: indexDocs.filter((doc) => !filled.size || !filled.has(docExchange(doc))),
    exchange: venue.exchange,
    holdings: options.holdings,
    equityUsd: options.equityUsd,
  });
  // A live price shock goes first. It must already be admitted to the queue: order only, no gate.
  const shocked = new Set(
    indexDocs.filter((doc) => doc?.priorityOverride === 1).map((doc) => upperSymbol(doc.symbol))
  );
  const first = queued.symbols.filter((symbol) => shocked.has(symbol));
  return uniqueSymbols([...first, ...queued.symbols, ...queued.etfSymbols], excludeOption(options));
}

/** Stratified triage per open venue, soonest close first. Null when no row is on an open venue. */
function triageWalkSymbols(rows, now, options) {
  const exclude = excludeOption(options);
  const symbols = [];
  const seen = new Set();
  let matched = false;
  for (const venue of openExchangesByClose(now)) {
    const batch = rows.filter((row) => {
      const suffix = symbolExchangeSuffix(row?.symbol);
      return suffix === venue.exchange || suffix === venue.exchangeCode;
    });
    if (!batch.length) continue;
    matched = true;
    const queued = stratifiedTriage({
      rows: batch,
      holdings: options.holdings,
      equityUsd: options.equityUsd,
    });
    for (const symbol of [...queued.symbols, ...queued.etfSymbols]) {
      if (!symbol || seen.has(symbol) || exclude.has(symbol)) continue;
      const row = batch.find(
        (item) => symbolExchangeSuffix(item?.symbol) && String(item.symbol).toUpperCase() === symbol
      );
      if (row && buyBarPreGate(row, now).admit !== true) continue;
      seen.add(symbol);
      symbols.push(symbol);
    }
  }
  return matched ? symbols : null;
}

/**
 * Test for names no order can be placed on now: a venue that refuses, a contract IBKR does not
 * have, or a line it does not list.
 *
 * @returns {(symbol: string) => boolean}
 */
export function unbuyableNow(now = new Date()) {
  const venues = venueCooldownExchanges(now);
  const unlisted = contractCooldownSymbols(now);
  return (symbol) =>
    isIbkrUnlistedLine(symbol) ||
    isVenueCooled(symbol, venues) ||
    unlisted.has(String(symbol || "").toUpperCase());
}

export function stratifiedWalkSymbols(screen, now, options = {}) {
  const cooled = saleCooldownSymbols(now);
  const unbuyable = unbuyableNow(now);
  const indexDocs = (Array.isArray(screen?.indexDocs) ? screen.indexDocs : []).filter(
    (doc) => !cooled.has(String(doc?.symbol || "").toUpperCase()) && !unbuyable(doc?.symbol)
  );
  if (indexDocs.length) return indexWalkSymbols(indexDocs, now, options);
  const rows = (Array.isArray(screen?.triageRows) ? screen.triageRows : [])
    .filter((row) => !unbuyable(row?.symbol))
    .map((row) => {
      const until = cooled.get(String(row?.symbol || "").toUpperCase());
      return until ? { ...row, cooldownUntil: until } : row;
    });
  if (!rows.length) return null;
  return triageWalkSymbols(rows, now, options);
}

/** Every market closed: stage index docs, else ready names per market, else the ranked list. */
function closedMarketWalk(screen, now, earnings, exclude, excludeSet) {
  const indexDocs = Array.isArray(screen?.indexDocs) ? screen.indexDocs : [];
  if (indexDocs.length) {
    return stagedClosedIndexSymbols(indexDocs, now).filter((symbol) => !excludeSet.has(symbol));
  }
  if (hasTriageLists(screen)) {
    return weekendReadyQueue(screen.readySymbols || [], now, WEEKEND_READY_PER_MARKET, {
      exclude,
    });
  }
  const excluded = upperSymbolSet(exclude);
  return orderSymbolsForTrade(orderedScreenSymbols(screen), now, earnings).filter(
    (sym) => !excluded.has(sym)
  );
}

/** Open markets: ready names in soonest-close waves, then a capped batch of unreadable ones. */
function openTriageWalk(screen, now, earnings, exclude) {
  const ready = splitBySession(screen.readySymbols || [], now);
  const unread = splitBySession(screen.unreadableSymbols || [], now);
  const readyWaves = openExchangeWaves(orderSymbolsForTrade(ready.open, now, earnings), now, {
    exclude,
  });
  const unreadBatch = openExchangeBatch(orderSymbolsForTrade(unread.open, now, earnings), now, {
    exclude,
  });
  return uniqueSymbols([...readyWaves, ...unreadBatch]);
}

function hasTriageLists(screen) {
  return Array.isArray(screen?.readySymbols) || Array.isArray(screen?.unreadableSymbols);
}

/**
 * Unified walk queue for one saved screen:
 * - When any catalog market is open:
 *   1) the stratified index or triage-row queue for the soonest-closing open venue;
 *   2) else Tier 1: all open exchanges' buy-bar-clearing (`ready.open`) stocks in waves
 *      ordered by soonest-closing exchange first so live buyable names never wait behind
 *      unreadable rows and no single exchange starves a closing exchange;
 *      Tier 2: capped `openExchangeBatch` of `unreadable.open` across open exchanges.
 * - When every catalog market is closed: staged index docs, `weekendReadyQueue`
 *   (3 ready names per market, soonest open first), or `orderSymbolsForTrade` when
 *   triage arrays are absent.
 *
 * @param {object|string[]|null} screenOrSymbols
 * @param {Date} [now]
 * @param {object|null} [earningsBySymbol]
 * @param {{ exclude?: Iterable<string>, holdings?: object[], equityUsd?: number|null, filledExchanges?: Iterable<string>, buysToday?: number, deployedPct?: number, maxDeployedPct?: number }} [options]
 * @returns {string[]}
 */
function withoutLondonIob(symbols) {
  return (symbols || []).filter((symbol) => !isIbkrUnlistedLine(symbol));
}

export function screenWalkSymbols(
  screenOrSymbols,
  now = new Date(),
  earningsBySymbol = null,
  options = {}
) {
  if (!screenOrSymbols) return [];
  const screen = Array.isArray(screenOrSymbols) ? { symbols: screenOrSymbols } : screenOrSymbols;
  const earnings = earningsBySymbol || screen?.earningsReportDates || null;
  const exclude = options.exclude || null;
  const excludeSet = asExcludeSet(exclude);

  if (!hasOpenStockExchange(now)) {
    return withoutLondonIob(closedMarketWalk(screen, now, earnings, exclude, excludeSet));
  }
  const stratified = stratifiedWalkSymbols(screen, now, {
    exclude: excludeSet,
    holdings: options.holdings,
    equityUsd: options.equityUsd,
    filledExchanges: options.filledExchanges,
    buysToday: options.buysToday,
    deployedPct: options.deployedPct,
    maxDeployedPct: options.maxDeployedPct,
  });
  if (stratified) return withoutLondonIob(stratified);
  if (hasTriageLists(screen))
    return withoutLondonIob(openTriageWalk(screen, now, earnings, exclude));
  const ordered = orderSymbolsForTrade(orderedScreenSymbols(screen), now, earnings);
  return withoutLondonIob(openExchangeBatch(ordered, now, { exclude }));
}

export function selectNextSymbol(symbols, blockedUntil, now = new Date(), exclude = null) {
  const t = now.getTime();
  const skip = upperSymbol(exclude);
  for (const raw of symbols || []) {
    const symbol = upperSymbol(raw);
    if (!symbol || symbol === skip) continue;
    const until = blockedUntil.get(symbol);
    if (until && new Date(until).getTime() > t) continue;
    return symbol;
  }
  return null;
}
