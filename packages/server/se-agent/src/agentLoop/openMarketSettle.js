import { openMarketBuyPlan } from "../decisions/openMarketBuy.js";
import {
  MAX_OPEN_MARKET_BUYS_PER_DAY,
  normalizeOpenMarketBuyDayState,
  selectOpenMarketBuysDue,
} from "../decisions/screenOpenMarketBuys.js";
import { topUpCandidates } from "../decisions/openMarket/topUp.js";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { brokerHaltActive } from "./brokerHalt.js";
import logger from "@buydy/se-logger";
import {
  loadManagedScope,
  readWorkingBuySymbols,
  refreshHoldingsAndSell,
} from "./openMarketSells.js";
import {
  collectOpenMarketBuyRows,
  placeDueBuys,
  publishFullExchanges,
  publishSeats,
} from "./openMarketBuys.js";

/** A readiness symbol that is now held or working needs no readiness pass. */
function clearSeatedReadiness(pass, { heldSymbols, workingSymbols }) {
  if (
    pass.readinessSymbol &&
    (heldSymbols.has(String(pass.readinessSymbol).toUpperCase()) ||
      workingSymbols.has(String(pass.readinessSymbol).toUpperCase()))
  ) {
    pass.readinessSymbol = null;
  }
}

/** True (and reported once per venue-open) when today's buy cap is already used. */
async function dailyCapReached(run) {
  const { market, opts } = run;
  if (market.dayState.buys.length < MAX_OPEN_MARKET_BUYS_PER_DAY) return false;
  if (!market.reportedOpenMarketCheck) {
    market.reportedOpenMarketCheck = true;
    await opts.onOpenMarketBuy?.({
      symbol: null,
      placed: false,
      reason: "daily_buy_cap",
      waiting: [],
      due: [],
      buysToday: market.dayState.buys.length,
    });
  }
  return true;
}

const tradesNow = (item, now) => symbolExchangeSession(item.symbol, now).isOpen === true;

/**
 * Why no seat is due. Every idle check used to read `no_open_market`, also with markets open and
 * every seat waiting for a verdict, which hid two weeks without a buy (2026-12-18..31).
 *
 * @param {{ unconfirmed?: object[], belowZone?: object[] }} plan
 * @param {Date} now
 */
export function idleBuyReason(plan, now) {
  if ((plan.belowZone || []).some((item) => tradesNow(item, now))) return "below_buy_zone";
  if ((plan.unconfirmed || []).some((item) => tradesNow(item, now))) return "no_confirmed_seat";
  return "no_open_market";
}

async function reportOpenMarketCheck(run, { plan, due, screenRows, counts }) {
  const { market, opts } = run;
  if (market.reportedOpenMarketCheck) return;
  market.reportedOpenMarketCheck = true;
  await opts.onOpenMarketBuy?.({
    symbol: null,
    placed: false,
    reason: due.length ? "open_market_check" : idleBuyReason(plan, new Date()),
    waiting: plan.waiting.map((item) => item.symbol),
    belowZone: (plan.belowZone || []).map((item) => item.symbol),
    unconfirmed: (plan.unconfirmed || []).map((item) => item.symbol),
    due: due.map((item) => item.symbol),
    buysToday: market.dayState.buys.length,
    screenCount: screenRows.length,
    ...counts,
  });
}

/**
 * Without the agent's theses it cannot tell its own names from the owner's, so it buys nothing
 * it could not later manage. Sells already wait the same way (`ownership_unknown`).
 */
export async function ownershipBlocksBuys(run, heldSymbols, queue = []) {
  const scope = await loadManagedScope(run, heldSymbols);
  if (!scope.unknown) return false;
  logger.warn("open-market buys skipped: agent theses unreadable", {
    action: "openMarketBuysSkipped",
    reason: "ownership_unknown",
    due: queue.map((item) => item.symbol),
    error: scope.error,
  });
  return true;
}

/** Plan and place the open-market buys that are due now. */
async function buyDueNames(run, book, now) {
  const { market } = run;
  const { rows, screenRows, counts } = await collectOpenMarketBuyRows(run, {
    ...book,
    now,
  });
  const plan = openMarketBuyPlan(rows, now, {
    buyZone: run.opts.buyZone,
    heldSymbols: book.heldSymbols,
    workingSymbols: book.workingSymbols,
    focusExchanges: market.activePreopen.map((entry) => entry.exchange),
    presetSymbols: market.activePreopen.flatMap((entry) => entry.symbols || []),
  });
  const dueRaw = plan.due.filter((item) => !market.boughtOpenMarkets.has(item.symbol));
  // Strongest bank seat first. A refused name does not use the exchange's daily slot,
  // so the next name on that market is tried in this same pass.
  const due = selectOpenMarketBuysDue(dueRaw, market.dayState, {
    now,
    maxPerDay: MAX_OPEN_MARKET_BUYS_PER_DAY,
  });
  await reportOpenMarketCheck(run, { plan, due, screenRows, counts });
  const queue = dueRaw.length ? dueRaw : due;
  if (!queue.length) return;
  if (await ownershipBlocksBuys(run, book.heldSymbols, queue)) return;
  await placeDueBuys(run, queue, book, now);
}

/**
 * After new names, fill up the agent's own small winners (see `topUp.js`). One per exchange a day,
 * through the same queue, so a top-up uses the exchange's first slot like any other buy.
 */
async function topUpSmallWinners(run, book, now) {
  const { market } = run;
  if (brokerHaltActive(market) || market.brokerHaltedThisPass) return;
  if (market.dayState.buys.length >= MAX_OPEN_MARKET_BUYS_PER_DAY) return;
  const scope = await loadManagedScope(run, book.heldSymbols);
  if (scope.unknown) return;
  const queue = topUpCandidates(market.positions, {
    equityUsd: run.pass.equityUsd,
    now,
    workingSymbols: book.workingSymbols,
    isManaged: (symbol) => book.heldSymbols.has(symbol) && (scope.all || scope.symbols.has(symbol)),
  }).filter((item) => !market.boughtOpenMarkets.has(item.symbol));
  if (queue.length) await placeDueBuys(run, queue, book, now);
}

/**
 * Once per step, before the model: refresh holdings and working orders, sell broken holdings
 * on open venues, then buy qualified names on open venues. Code places these orders, never the model.
 */
export async function settleOpenMarketBuys(run) {
  const { opts, market } = run;
  if (run.aborted()) return;
  if (brokerHaltActive(market)) return;
  market.brokerHaltedThisPass = false;
  const now = new Date();
  const heldSymbols = new Set(run.pass.heldSymbols);
  if (typeof opts.readPositions === "function") {
    if (await refreshHoldingsAndSell(run, heldSymbols, now)) return;
  }
  const workingSymbols = await readWorkingBuySymbols(run);
  const book = { heldSymbols, workingSymbols };
  publishSeats(run, book);
  clearSeatedReadiness(run.pass, book);

  if (typeof opts.placeOpenMarketBuy !== "function") return;
  market.dayState = normalizeOpenMarketBuyDayState(market.dayState, now);
  publishFullExchanges(run);
  if (await dailyCapReached(run)) return;
  await buyDueNames(run, book, now);
  await topUpSmallWinners(run, book, now);
}
