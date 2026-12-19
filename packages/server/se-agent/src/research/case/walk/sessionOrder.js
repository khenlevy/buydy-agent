import { marketClock } from "../../../sessions/marketTime.js";
import {
  snapshotExchangeSessions,
  symbolExchangeSession,
} from "../../../sessions/exchangeSessions.js";
import { futureEarningsReportDate } from "../../filingPriority.js";
import { compareScreenRanks } from "../screenRanks.js";
import {
  isOpenSession,
  splitBySession,
  symbolIsOpen,
  upperSymbol,
  upperSymbolSet,
} from "../symbols.js";

/** How many ready names to prepare per closed market before Monday's open. */
export const WEEKEND_READY_PER_MARKET = 3;

const AMERICAS = new Set(["US", "TO", "V", "MX", "SA", "BR"]);

/** Tie-break band when two markets open at the same minute. */
const OPEN_SOON_BAND = Object.freeze({ AU: 0, TSE: 1, KO: 2, KQ: 2 });

function openSoonBand(exchange) {
  const code = String(exchange || "").toUpperCase();
  if (Object.hasOwn(OPEN_SOON_BAND, code)) return OPEN_SOON_BAND[code];
  return AMERICAS.has(code) ? 4 : 3;
}

/** Keep the lower of two minute counts; null means unknown. */
export function soonerMinutes(current, next) {
  if (next != null && (current == null || next < current)) return next;
  return current;
}

function byMinutesThenBand(a, b) {
  const am = a.minutes == null ? Number.POSITIVE_INFINITY : a.minutes;
  const bm = b.minutes == null ? Number.POSITIVE_INFINITY : b.minutes;
  return am - bm || a.band - b.band || a.exchange.localeCompare(b.exchange);
}

/**
 * Ready names only, a few per market, soonest open first.
 * Australia, then Japan, then Korea, then Europe, then the Americas when the clock ties.
 *
 * @param {string[]} symbols
 * @param {Date} [now]
 * @param {number} [perMarket]
 * @param {{ exclude?: Iterable<string> }} [options]
 */
export function weekendReadyQueue(
  symbols,
  now = new Date(),
  perMarket = WEEKEND_READY_PER_MARKET,
  options = {}
) {
  const excluded = upperSymbolSet(options.exclude);
  const groups = new Map();
  for (const raw of symbols || []) {
    const symbol = upperSymbol(raw);
    if (!symbol || excluded.has(symbol)) continue;
    const exchange = symbolExchangeSession(symbol, now).exchange || "UNKNOWN";
    const minutes = marketClock(symbol, now).minutesToOpen;
    const group = groups.get(exchange) || {
      exchange,
      symbols: [],
      minutes,
      band: openSoonBand(exchange),
    };
    if (group.symbols.length < perMarket && !group.symbols.includes(symbol)) {
      group.symbols.push(symbol);
    }
    group.minutes = soonerMinutes(group.minutes, minutes);
    groups.set(exchange, group);
  }
  return [...groups.values()].sort(byMinutesThenBand).flatMap((group) => group.symbols);
}

export function hasOpenStockExchange(now = new Date()) {
  return snapshotExchangeSessions(now).some(
    (row) => row.isOpen && String(row.exchange || "").toUpperCase() !== "BYBIT"
  );
}

/**
 * An open case on a closed venue must not hold the scan while a stock market is open.
 * The name stays eligible. The live market is researched now, not on a later revisit.
 */
export function closedCaseBlocksLiveMarket(caseDoc, now = new Date()) {
  if (!caseDoc?.symbol) return false;
  if (caseDoc.status && caseDoc.status !== "OPEN") return false;
  if (!hasOpenStockExchange(now)) return false;
  const session = symbolExchangeSession(caseDoc.symbol, now);
  if (!session.known) return false;
  return session.isOpen !== true;
}

/**
 * Walk order once a screen has been split by the stored buy bar.
 * Ready open names, then unreadable open names, then the same two groups for closed markets.
 * A screen without those lists returns null so the caller keeps the full symbol order.
 *
 * @param {object|null} screen
 * @param {Date} [now]
 * @returns {string[]|null}
 */
export function triageCursorSymbols(screen, now = new Date()) {
  const hasTriage = Array.isArray(screen?.readySymbols) || Array.isArray(screen?.unreadableSymbols);
  if (!hasTriage) return null;
  if (!hasOpenStockExchange(now)) return weekendReadyQueue(screen.readySymbols || [], now);
  const ready = splitBySession(screen.readySymbols || [], now);
  const unread = splitBySession(screen.unreadableSymbols || [], now);
  return [...ready.open, ...unread.open, ...ready.shut, ...unread.shut];
}

export function orderedScreenSymbols(screen) {
  const ranks = Array.isArray(screen?.ranks) ? screen.ranks : [];
  if (!ranks.length) {
    return (screen?.symbols || []).map((item) => upperSymbol(item)).filter(Boolean);
  }
  return [...ranks]
    .filter((row) => row?.symbol)
    .sort(compareScreenRanks)
    .map((row) => upperSymbol(row.symbol))
    .filter(Boolean);
}

function reportDue(symbol, earningsBySymbol, now) {
  if (!earningsBySymbol || typeof earningsBySymbol !== "object") return null;
  const key = upperSymbol(symbol);
  return futureEarningsReportDate(earningsBySymbol[key] || earningsBySymbol[symbol], now);
}

/** Names with an announced future report first, soonest date first; then the rest in order. */
function orderGroup(rows) {
  const soon = rows.filter((row) => row.due);
  const rest = rows.filter((row) => !row.due);
  soon.sort((a, b) => a.due.localeCompare(b.due) || a.index - b.index);
  return [...soon, ...rest].map((row) => row.symbol);
}

/**
 * Open markets first. Inside the open group and inside the closed group, the
 * incoming rank is kept. An unknown venue stays with the closed group.
 * A buy still waits until that name's market is open.
 *
 * @param {string[]} symbols
 * @param {Date} [now]
 * @param {object|null} [earningsBySymbol]
 */
export function orderSymbolsForTrade(symbols, now = new Date(), earningsBySymbol = null) {
  const open = [];
  const shut = [];
  (symbols || []).forEach((symbol, index) => {
    if (!symbol) return;
    const row = {
      symbol,
      index,
      due: reportDue(symbol, earningsBySymbol, now),
    };
    if (symbolIsOpen(symbol, now)) open.push(row);
    else shut.push(row);
  });
  return [...orderGroup(open), ...orderGroup(shut)];
}

/**
 * First name in the listed order.
 *
 * @param {string[]} symbols
 * @param {(symbol: string) => { known?: boolean, isOpen?: boolean | null }} [_sessionFor]
 * @param {Date} [now]
 */
export function firstTradableSymbol(
  symbols,
  _sessionFor,
  now = new Date(),
  earningsBySymbol = null
) {
  return orderSymbolsForTrade(symbols, now, earningsBySymbol)[0] || null;
}

/** One quick line per open exchange on the screen, before any deep dive. */
export function openMarketSweep(symbols, now = new Date()) {
  const groups = new Map();
  for (const symbol of symbols || []) {
    const session = symbolExchangeSession(symbol, now);
    if (!isOpenSession(session) || !session.exchange) continue;
    const row = groups.get(session.exchange) || {
      exchange: session.exchange,
      count: 0,
      first: symbol,
    };
    row.count += 1;
    groups.set(session.exchange, row);
  }
  return [...groups.values()];
}

function openSymbolSet(symbols, now) {
  return new Set(splitBySession(symbols, now).open);
}

/**
 * Ready / stored-failure / missing-data counts for open venues on one screen.
 * Walk count alone is not the exchange size.
 *
 * @param {object|null} screen
 * @param {string[]} openWalkSymbols
 * @param {Date} [now]
 */
export function openMarketTriageCounts(screen, openWalkSymbols = [], now = new Date()) {
  const readyOpen = openSymbolSet(screen?.readySymbols, now);
  const unreadOpen = openSymbolSet(screen?.unreadableSymbols, now);
  const outOpen = openSymbolSet(
    (Array.isArray(screen?.storeRejects) ? screen.storeRejects : []).map((row) => row?.symbol),
    now
  );
  const walkOpen = openSymbolSet(openWalkSymbols, now);
  let missingKept = 0;
  for (const symbol of walkOpen) {
    if (unreadOpen.has(symbol)) missingKept += 1;
  }
  return {
    ready: readyOpen.size,
    out: outOpen.size,
    missingKept,
    walk: walkOpen.size,
  };
}
