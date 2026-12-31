import logger from "@buydy/se-logger";
import {
  MAX_OPEN_MARKET_BUYS_PER_DAY,
  recordOpenMarketBuyDay,
} from "../decisions/screenOpenMarketBuys.js";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import {
  BROKER_HALT_REASONS,
  BUDGET_STOP_REASONS,
  MAX_BUY_TRIES_PER_EXCHANGE,
  OPEN_MARKET_SCREEN_TTL_MS,
} from "./loopConstants.js";
import { applyBoardToPass, errorText } from "./loopHelpers.js";
import { isSessionOrRateLimitHaltError, noteBrokerHalt, sessionRetryReason } from "./brokerHalt.js";

const STOP = true;

/** The seated board: the latest `readBoard()`, else the board from the start of the cycle. */
function readBoardRows(opts) {
  let boardRows = Array.isArray(opts.tablePeers) ? opts.tablePeers : [];
  if (typeof opts.readBoard === "function") {
    try {
      const fresh = opts.readBoard();
      if (Array.isArray(fresh)) boardRows = fresh;
    } catch {
      /* keep the board from the start of the cycle */
    }
  }
  return boardRows;
}

/** Wide-walk screen rows, cached for five minutes. A failed fetch serves the last cache. */
async function loadWalkScreenRows(run, { now, heldSymbols, workingSymbols }) {
  const { market, opts } = run;
  const cacheFresh =
    Array.isArray(market.screenCache.rows) &&
    Date.now() - market.screenCache.at < OPEN_MARKET_SCREEN_TTL_MS;
  if (cacheFresh) {
    return market.screenCache.rows;
  }
  try {
    const fetched = await opts.readOpenMarketBuyRows({
      now,
      heldSymbols: [...heldSymbols],
      workingSymbols: [...workingSymbols],
    });
    const list = Array.isArray(fetched) ? fetched : [];
    market.screenCache = { at: Date.now(), rows: list };
    return list;
  } catch {
    // Transient screen failure: the last cached rows (or none) still apply this step.
    return Array.isArray(market.screenCache.rows) ? market.screenCache.rows : [];
  }
}

/**
 * Candidate rows for open-market buys: the bank (seated board) only. A screen or preopen row
 * has not beaten a seat, so it is never bought straight from the screen. The wide-walk screen
 * is still read here: its cache is the research lead list for open markets (`screenedSymbols`).
 */
export async function collectOpenMarketBuyRows(run, book) {
  const { opts, market } = run;
  const rows = readBoardRows(opts);
  let screenRows = [];
  if (market.activePreopen.length) {
    screenRows = market.activePreopen.flatMap((entry) =>
      Array.isArray(entry.rows) ? entry.rows : []
    );
  } else if (typeof opts.readOpenMarketBuyRows === "function") {
    screenRows = await loadWalkScreenRows(run, book);
  }
  const counts = {
    boardRowCount: rows.length,
    preopenScreenRowCount: market.activePreopen.length ? screenRows.length : 0,
    fetchFallbackRowCount: 0,
    mergedRowCount: rows.length,
  };
  logger.business("[agent] open-market-buy-rows", {
    ...counts,
    screenLeadCount: screenRows.length,
    activePreopen: market.activePreopen.length,
    source: "bank_only",
  });
  return { rows, screenRows, counts };
}

/** Copy the settle step's held/working sets onto the pass and the tool context. */
export function publishSeats(run, { heldSymbols, workingSymbols }) {
  run.pass.heldSymbols = [...heldSymbols];
  run.pass.workingSymbols = [...workingSymbols];
  run.researchSession.heldSymbols = run.pass.heldSymbols;
  run.researchSession.workingSymbols = run.pass.workingSymbols;
}

/** After a placed buy the board may have changed seats; re-read it for the tools. */
function refreshSeatedBoard(run) {
  if (typeof run.opts.readBoard !== "function") return;
  try {
    const refreshedBoard = run.opts.readBoard();
    if (Array.isArray(refreshedBoard)) {
      run.researchSession.tablePeers = refreshedBoard;
      applyBoardToPass(run.pass, refreshedBoard);
    }
  } catch {
    /* ignore */
  }
}

/** Tell research which exchanges have used all of today's buys. */
export function publishFullExchanges(run) {
  const max = positiveInt(
    run.opts?.exchangeBuyLimits?.maxBuysPerExchange,
    DEFAULT_MAX_BUYS_PER_EXCHANGE
  );
  const full = [...fillsByExchange(run.market.dayState)]
    .filter(([, fills]) => fills >= max)
    .map(([exchange]) => String(exchange).toUpperCase());
  run.pass.fullExchanges = full;
  run.researchSession.fullExchanges = full;
}

/** Book one placed buy: the exchange's daily slot, the durable day state, and the seat. */
function recordPlacedBuy(run, { item, result, exchangeKey, book, filledExchanges, now }) {
  const { market, opts } = run;
  const exchange =
    item.exchange || result?.session?.exchange || symbolExchangeSession(item.symbol, now).exchange;
  filledExchanges.add(String(exchange || exchangeKey).toUpperCase());
  market.dayState = recordOpenMarketBuyDay(market.dayState, { symbol: item.symbol, exchange }, now);
  publishFullExchanges(run);
  if (typeof opts.writeOpenMarketBuyDayState === "function") {
    try {
      opts.writeOpenMarketBuyDayState(market.dayState);
    } catch {
      /* ignore durable day-state write failures */
    }
  }
  const fillStatus = String(result?.fill?.status || "").toLowerCase();
  if (fillStatus === "filled") {
    book.heldSymbols.add(item.symbol);
  } else {
    book.workingSymbols.add(item.symbol);
  }
  publishSeats(run, book);
  refreshSeatedBoard(run);
}

/** Try one due name. Returns STOP when no further name may be tried this step. */
async function tryOneBuy(run, item, attempt) {
  const { opts, market } = run;
  const { exchangeKey, exchangeTries } = attempt;
  const tried = exchangeTries.get(exchangeKey) || 0;
  try {
    const result = await opts.placeOpenMarketBuy(item.row);
    if (result?.reason !== "trade_plan_unavailable") {
      exchangeTries.set(exchangeKey, tried + 1);
    }
    await opts.onOpenMarketBuy?.(
      result && item.bankRank != null ? { ...result, bankRank: item.bankRank } : result
    );
    if (sessionRetryReason(result?.reason)) {
      noteBrokerHalt(market);
      return STOP;
    }
    if (result?.reason !== "exchange_session_closed") {
      market.boughtOpenMarkets.add(item.symbol);
    }
    if (result?.placed === true) {
      recordPlacedBuy(run, { ...attempt, item, result });
      if (market.dayState.buys.length >= MAX_OPEN_MARKET_BUYS_PER_DAY) return STOP;
    }
    if (BROKER_HALT_REASONS.has(result?.reason)) {
      market.brokerHaltedThisPass = true;
      return STOP;
    }
    return BUDGET_STOP_REASONS.has(result?.reason);
  } catch (error) {
    market.boughtOpenMarkets.add(item.symbol);
    const haltBroker = isSessionOrRateLimitHaltError(error);
    if (haltBroker) noteBrokerHalt(market);
    await opts.onOpenMarketBuy?.({
      symbol: item.symbol,
      placed: false,
      reason: "buy_check_failed",
      error: errorText(error),
    });
    return haltBroker;
  }
}

/** Second fill on one exchange in a day: only a top bank seat may take it. */
const DEFAULT_MAX_BUYS_PER_EXCHANGE = 2;
const DEFAULT_REPEAT_BUY_RANK = 3;

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : fallback;
}

function fillsByExchange(dayState) {
  const counts = new Map();
  for (const row of dayState?.buys || []) {
    const key = String(row?.exchange || "").toUpperCase();
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

/**
 * The first fill on an exchange is open to any due seat. A later fill the same day only goes
 * to a seat ranked in the bank's top `repeatBuyRank`, up to `maxBuysPerExchange` fills: a
 * stronger second name is not skipped, and a middling one does not double up on one venue.
 */
export function exchangeAllowsBuy(item, fills, options = {}) {
  if (fills <= 0) return true;
  const max = positiveInt(options.maxBuysPerExchange, DEFAULT_MAX_BUYS_PER_EXCHANGE);
  const rank = positiveInt(options.repeatBuyRank, DEFAULT_REPEAT_BUY_RANK);
  return fills < max && item?.bankRank != null && item.bankRank <= rank;
}

/**
 * Walk the due queue, strongest bank seat first. See {@link exchangeAllowsBuy} for the
 * per-exchange daily limit; at most six attempts per exchange. Never force-retry a symbol once
 * evaluated; purely local pre-checks (`exchange_session_closed`, or `placement_disabled` during
 * IBKR nightly maintenance) wait cleanly without touching the broker.
 */
export async function placeDueBuys(run, queue, book, now) {
  const filledExchanges = new Set(
    (run.market.dayState.buys || []).map((row) => String(row.exchange || "").toUpperCase())
  );
  const exchangeTries = new Map();
  const limits = run.opts?.exchangeBuyLimits || {};
  for (const item of queue) {
    const exchangeKey = String(item.exchange || item.session?.exchange || "").toUpperCase();
    if (!exchangeKey || exchangeKey === "BYBIT") continue;
    const fills = fillsByExchange(run.market.dayState).get(exchangeKey) || 0;
    if (!exchangeAllowsBuy(item, fills, limits)) continue;
    if ((exchangeTries.get(exchangeKey) || 0) >= MAX_BUY_TRIES_PER_EXCHANGE) continue;
    const attempt = { exchangeKey, exchangeTries, filledExchanges, book, now };
    if (await tryOneBuy(run, item, attempt)) break;
  }
}
