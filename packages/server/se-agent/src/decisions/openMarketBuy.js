/**
 * Open-market buy and sell execution for one name. Code, not the model, places these orders.
 *
 * Every refusal `reason: "..."` literal stays in this file: the trader state machine
 * (`app-agent-cron/src/traderStateMachine.js`) reads them from this source text.
 * Pure helpers live in `./openMarket/*`.
 */
import { clearsBuyQualityBar } from "./buyQualityBar.js";
import {
  evaluateHoldingHealth,
  extractStoredCompanyPrice,
  loadSingleCompanyFromDeepDive,
  resolvePositionQuantity,
  resolvePositionSymbol,
} from "./portfolioManager.js";
import { unconvertedValuation } from "./portfolio/valuationCurrency.js";
import { formatOpportunityThesis } from "../journal/opportunitySlate.js";
import { closeDecision } from "../sessions/marketTime.js";
import { holidayCalendarCoverage } from "@buydy/iso-opening-hours";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { computeDeterministicTradeSizing } from "../tools/brokerTools.js";
import { upperText } from "../shared/text.js";
import { clampTradePlan, tradePlanGap } from "./clampTradePlan.js";
import { tranchePctForBuy } from "./trancheSize.js";
import { floorToBrokerLot, minimumOrderExceedsSeat } from "./boardLot.js";
import { claimBuyIntent } from "./orderIntent.js";
import { activeContractCooldown, recordContractNoMatch } from "./contractCooldown.js";
import { closeInstrumentMiss, recordInstrumentMiss } from "./instrumentMisses.js";
import { activeSaleCooldown, saleCooldownStateUnreadable } from "./postSaleCooldown.js";
import { activeVenueCooldown, recordVenueRefusal, symbolExchange } from "./venueCooldown.js";
import logger from "@buydy/se-logger";
import { isGateway503, placeWithGateway503Retry } from "./openMarket/gatewayRetry.js";
import {
  buildBuyOrder,
  failedStoredDcfReasons,
  isBrokerBuyRefusal,
  planInputsSummary,
  rowWithStoredBar,
  saveBuyThesis,
  seatUpsideBelowBar,
  tradePlanInput,
} from "./openMarket/buyOrder.js";
import { gateBuy } from "./openMarket/buyGates.js";
import { topUpRoomUsd } from "./openMarket/topUp.js";
import {
  budgetFor,
  canPlaceOrders,
  errorText,
  isBybitBroker,
  isIbkrBroker,
  loadExecutionPortfolio,
} from "./openMarket/executionContext.js";
import {
  buildSellOrder,
  loadSellThesis,
  offlineHealth,
  recentExitOrder,
  recordSellAfterFill,
  saveRatchetedStop,
  syncBrokerStop,
} from "./openMarket/sellOrder.js";
import { cancelProtectiveOrders } from "./openMarket/protectiveCancel.js";
import { isCapacityRefusal } from "./rotation/pickRotation.js";
import { finiteReading } from "../shared/numbers.js";

export { isGateway503, placeWithGateway503Retry } from "./openMarket/gatewayRetry.js";
export { openMarketBuyCandidates, openMarketBuyPlan } from "./openMarket/buyPlan.js";

/**
 * Refusal builder for one buy: `{ symbol, placed: false, ...fields, inputs, session, budget? }`.
 */
function buyRefusal(symbol, decisionInputs, session, row) {
  const seated = formatOpportunityThesis(row);
  return (fields, { budget, inputs } = {}) => {
    const thesis = fields?.thesis || seated;
    return {
      symbol,
      placed: false,
      ...fields,
      ...(thesis ? { thesis } : {}),
      inputs: inputs || decisionInputs,
      session,
      ...(budget ? { budget } : {}),
    };
  };
}

/** Session, cooldown, placement switch, broker, and close guard. No reads. */
function buyPreflight(input, { symbol, now, session, refuse }) {
  if (!isBybitBroker(input.broker) && (!session.known || session.isOpen !== true)) {
    return { refusal: refuse({ reason: "exchange_session_closed" }) };
  }
  const calendar = isBybitBroker(input.broker) ? null : holidayCalendarCoverage(symbol, now);
  if (calendar?.known === false) {
    // Past the last listed holiday a closed day reads as open. Sells still run on a live price.
    return {
      refusal: refuse({
        reason: "holiday_calendar_unknown",
        exchange: calendar.exchange,
        localDate: calendar.localDate,
        knownThrough: calendar.knownThrough,
      }),
    };
  }
  const venueCooldown = activeVenueCooldown(symbol, now);
  if (venueCooldown) {
    return {
      refusal: refuse({
        reason: "ibkr_venue_cooldown",
        reasons: [venueCooldown.reason],
        exchange: venueCooldown.exchange,
        cooldownUntil: venueCooldown.cooldownUntil,
      }),
    };
  }
  const contractCooldown = isIbkrBroker(input.broker) ? activeContractCooldown(symbol, now) : null;
  if (contractCooldown) {
    return {
      refusal: refuse({
        reason: "ibkr_contract_cooldown",
        reasons: [contractCooldown.reason],
        cooldownUntil: contractCooldown.cooldownUntil,
      }),
    };
  }
  if (saleCooldownStateUnreadable()) {
    return { refusal: refuse({ reason: "LOCAL_STATE_UNREADABLE" }) };
  }
  const saleCooldown = activeSaleCooldown(symbol, now);
  if (saleCooldown) {
    return {
      refusal: refuse({
        reason: "POST_SALE_COOLDOWN",
        cooldownUntil: saleCooldown.cooldownUntil,
      }),
    };
  }
  if (!input.allowOrderPlacement) return { refusal: refuse({ reason: "placement_disabled" }) };
  if (!canPlaceOrders(input.broker)) return { refusal: refuse({ reason: "broker_unavailable" }) };
  const closeGuard = closeDecision(symbol, now, input.closeGuardMinutes);
  if (closeGuard.action === "closed") {
    return { refusal: refuse({ reason: "market_closed", closeGuard }) };
  }
  if (closeGuard.action === "skip_read") {
    return { refusal: refuse({ reason: "close_guard_skip", closeGuard }) };
  }
  return { closeGuard };
}

/** Fresh company read, the buy bar on stored readings, and a stored price. */
async function readStoredBuy(input, { symbol, refuse }) {
  let company = null;
  try {
    company = await loadSingleCompanyFromDeepDive(input.provider, symbol);
  } catch (error) {
    return {
      refusal: refuse({ reason: "price_unread", error: errorText(error) }),
    };
  }
  const unconverted = input.row?.type === "etf" ? null : unconvertedValuation(company);
  if (unconverted) {
    // Not a verdict on the name, so the seat stays: the next valuation run corrects the row.
    return {
      refusal: refuse({ reason: "dcf_currency_unconverted", valuationCurrency: unconverted }),
    };
  }
  const row = rowWithStoredBar(input.row, company);
  // Both must clear: the fresh reading decides, and it never lifts a seat that was below the bar.
  if (!clearsBuyQualityBar(row) || seatUpsideBelowBar(input.row)) {
    return {
      refusal: refuse({ reason: "quality_bar", reasons: failedStoredDcfReasons(row, company) }),
    };
  }
  const price = extractStoredCompanyPrice(company);
  if (price.limitPrice == null || (isIbkrBroker(input.broker) && price.nativeLimitPrice == null)) {
    return { refusal: refuse({ reason: "no_stored_price" }) };
  }
  return { company, row, price };
}

/**
 * A buy refused only for capacity carries the name's readings (fresh plan stop and target),
 * so a rotation check can score it against the holdings. Other refusals are unchanged.
 */
function withCandidateReadings(refusal, stored) {
  if (!isCapacityRefusal(refusal?.reason)) return refusal;
  const { company, row, price } = stored;
  const planInput = tradePlanInput({ company, row, ...price });
  const plan = clampTradePlan(planInput);
  const metrics = company?.metrics || {};
  return {
    ...refusal,
    readings: {
      price: price.limitPrice ?? null,
      entryPrice: price.limitPrice ?? null,
      stop: plan?.stopPrice ?? null,
      target: plan?.targetPrice ?? null,
      atr: planInput.atr14 ?? null,
      upside: finiteReading(row?.upsidePct),
      priceChange1M: finiteReading(metrics.PriceChange1M),
      priceChange3M: finiteReading(metrics.PriceChange3M),
      daysHeld: 0,
    },
  };
}

/**
 * Live account, budget, and the held / working / budget blocks. A held name is bought again only
 * as a top-up (`row.topUp`), and then only for the dollars its normal size still lacks.
 */
async function readBuyBook(input, { symbol, refuse, row }) {
  let portfolio;
  try {
    portfolio = await loadExecutionPortfolio(input);
  } catch (error) {
    return {
      refusal: refuse({
        reason: "account_unavailable",
        error: errorText(error),
      }),
    };
  }
  const budget = budgetFor(portfolio, input.riskLimits);
  if (budget.equityUsd == null) return { refusal: refuse({ reason: "account_unavailable" }) };
  let topUpUsd = null;
  if (row?.topUp === true || budget.heldSymbols.includes(symbol)) {
    const position = portfolio.positions.find((item) => resolvePositionSymbol(item) === symbol);
    // `budget.tranchePct` is what caps a first buy's dollars, so a top-up ends at the same size.
    const { equityUsd, tranchePct } = budget;
    topUpUsd = row?.topUp === true ? topUpRoomUsd(position, { equityUsd, tranchePct }) : 0;
    if (!(topUpUsd > 0)) return { refusal: refuse({ reason: "already_held" }, { budget }) };
  }
  if (budget.workingBuySymbols.includes(symbol)) {
    return { refusal: refuse({ reason: "working_order_exists" }, { budget }) };
  }
  if (!budget.canOpenNewPosition) {
    const blockReason = budget.blockReason || "budget_exhausted";
    return {
      refusal: refuse({ reason: blockReason, reasons: [blockReason] }, { budget }),
    };
  }
  return { portfolio, budget, topUpUsd };
}

/** Keep a missed contract for the walk (cooldown) and for auto heal; close it once one is found. */
function noteContractLookup({ symbol, lot, decisionInputs, now }) {
  if (lot.lotSize != null) {
    closeInstrumentMiss({ symbol, now });
    return;
  }
  recordContractNoMatch({ symbol, cause: lot.cause, now });
  recordInstrumentMiss({
    symbol,
    reason: lot.cause,
    match: lot.match,
    inputs: decisionInputs,
    now,
  });
}

/** ATR-clamped bracket, deterministic sizing, and the broker's board-lot floor. */
async function sizeBuy(input, { symbol, stored, book, refuse, now, decisionInputs }) {
  const { company, row, price } = stored;
  const { budget, portfolio } = book;
  const planInput = tradePlanInput({ company, row, ...price });
  const plan = clampTradePlan(planInput);
  if (!plan) {
    const planGap = tradePlanGap(planInput);
    return {
      refusal: refuse(
        {
          reason: "trade_plan_unavailable",
          reasons: planGap ? [planGap] : [],
          planGap,
          planInputs: planInputsSummary(planInput),
        },
        { budget }
      ),
    };
  }
  const sized = computeDeterministicTradeSizing(
    {
      buydySymbol: symbol,
      side: "BUY",
      limitPrice: price.limitPrice,
      fairValue: price.fairValue,
      referencePrice: price.limitPrice,
      stopLossPrice: plan.stopPrice,
      takeProfitPrice: plan.targetPrice,
      thesis: formatOpportunityThesis(row),
      tranchePct: tranchePctForBuy(company, row, input.riskLimits || {}),
    },
    portfolio.account,
    portfolio.positions,
    input.riskLimits || {},
    portfolio.openOrders
  );
  if (book.topUpUsd != null) {
    const room = Math.floor(book.topUpUsd / price.limitPrice);
    sized.sizing.recommendedQuantity = Math.min(sized.sizing.recommendedQuantity, room);
  }
  const isin = decisionInputs?.isin || company?.company?.isin || company?.isin || row?.isin || null;
  const seatUsd = budget?.nextTradeCapUsd;
  if (
    minimumOrderExceedsSeat({
      priceUsd: price.limitPrice,
      lotShares: 1,
      seatUsd,
    })
  ) {
    return {
      refusal: refuse({ reason: "budget_exhausted", reasons: ["quantity_invalid"] }, { budget }),
    };
  }
  const lot = await floorToBrokerLot(input.broker, symbol, sized.sizing.recommendedQuantity, {
    currency: price.priceCurrency,
    ...(isin ? { isin } : {}),
    ...(decisionInputs?.identity ? { identity: decisionInputs.identity } : {}),
  });
  const requestedShares = sized.sizing.recommendedQuantity;
  noteContractLookup({ symbol, lot, decisionInputs, now });
  if (requestedShares > 0 && lot.reason === "lot_size_unknown") {
    return {
      refusal: refuse(
        {
          reason: lot.reason,
          reasons: lot.cause ? [lot.cause] : [],
          requestedShares,
          evaluatedAt: now.toISOString(),
        },
        { budget }
      ),
    };
  }
  if (requestedShares > 0 && lot.quantity === 0) {
    // Sizing is a per-order risk ceiling, not a balance that rolls into the next cycle.
    return {
      refusal: refuse(
        {
          reason: lot.reason,
          reasons: ["skip_below_broker_minimum"],
          requestedShares,
          lotSize: lot.lotSize,
          minSize: lot.minSize,
        },
        { budget }
      ),
    };
  }
  if (lot.quantity <= 0) {
    const reasons = sized.riskGateCheck?.reasons || ["budget_exhausted"];
    return {
      refusal: refuse({ reason: "budget_exhausted", reasons }, { budget }),
    };
  }
  return { sized, quantity: lot.quantity };
}

/**
 * IBKR will not trade this name for this account (permission, market data, regulation).
 * Log it with IBKR's redacted text, cool the exchange down for a day, and refuse the buy.
 */
function venueRefusal(error, { symbol, order, budget, refuse }) {
  const cooldown = recordVenueRefusal({
    symbol,
    venueReason: error.venueReason,
    ibkrCode: error.ibkrCode,
    ibkrMessage: error.ibkrMessage,
  });
  logger.business("[agent] ibkr venue refused", {
    action: "ibkrVenueRefused",
    reason: error.venueReason,
    symbol,
    exchange: symbolExchange(symbol),
    ibkrCode: error.ibkrCode || null,
    ibkrMessage: error.ibkrMessage || null,
    cooldownUntil: cooldown?.cooldownUntil || null,
    repeatAfterCooldown: cooldown?.repeatAfterCooldown === true,
  });
  return refuse(
    {
      reason: "ibkr_venue_refused",
      reasons: ["ibkr_venue_refused", error.venueReason],
      venueReason: error.venueReason,
      exchange: symbolExchange(symbol),
      ibkrMessage: error.ibkrMessage || null,
      error: error.message,
      order,
    },
    { budget }
  );
}

/** Place with 503 retry. Known broker refusals and a final 503 become refusals. */
async function placeBuy(input, { symbol, order, budget, refuse }) {
  try {
    const fill = await placeWithGateway503Retry(() => input.broker.placeOrder(order), {
      symbol,
      side: "BUY",
    });
    return { fill };
  } catch (error) {
    if (isGateway503(error)) {
      const message = error?.message || "IBKR gateway 503";
      return {
        refusal: refuse({ reason: "gateway_503", error: message }, { budget }),
      };
    }
    if (error?.code === "IBKR_VENUE_REFUSED") {
      return { refusal: venueRefusal(error, { symbol, order, budget, refuse }) };
    }
    if (isBrokerBuyRefusal(error)) {
      const code = error.code.toLowerCase();
      return {
        refusal: refuse({ reason: code, reasons: [code], error: error.message, order }, { budget }),
      };
    }
    throw error;
  }
}

/** Risk and entry gates, the per-day intent lock, the broker call, and the thesis journal. */
async function submitBuy(input, ctx, { stored, book, order, closeGuard, sizing }) {
  const { symbol, now, session, refuse, decisionInputs } = ctx;
  const { budget } = book;
  const { risk, entry } = await gateBuy(input, {
    ...ctx,
    order,
    book,
    closeGuard,
  });
  if (!risk.allowed) {
    return refuse(
      { reason: "risk_gate", reasons: risk.reasons },
      { budget, inputs: entry?.inputs || decisionInputs }
    );
  }
  const intent = await claimBuyIntent(symbol, now);
  if (!intent.ok) {
    return refuse({ reason: intent.reason || "ORDER_INTENT_LOCKED" }, { budget });
  }

  const placement = await placeBuy(input, { ...ctx, order, budget });
  if (placement.refusal) return placement.refusal;
  // A top-up keeps the first buy's thesis: its entry date, entry upside and stop still decide exits.
  if (book.topUpUsd == null) {
    await saveBuyThesis(input, {
      ...ctx,
      row: stored.row,
      company: stored.company,
      price: stored.price,
      sizing,
      order,
      limitPrice: stored.price.limitPrice,
      fill: placement.fill,
    });
  }
  return {
    symbol,
    placed: true,
    reason: "placed",
    thesis: order.thesis,
    session,
    order,
    fill: placement.fill,
    budget,
  };
}

/**
 * One budget-aware buy check for a seated name. A closed session does not place.
 * Never invents a price or guesses account equity if the broker summary fails.
 *
 * @param {{
 *   row: object,
 *   broker: object,
 *   provider?: object,
 *   allowOrderPlacement?: boolean,
 *   riskLimits?: object,
 *   saveThesis?: (thesis: object) => Promise<unknown>,
 *   now?: Date,
 * }} input
 */
export async function executeOpenMarketBuy(input = {}) {
  const now = input.now instanceof Date ? input.now : new Date();
  const symbol = upperText(input.row?.symbol);
  const session = symbolExchangeSession(symbol, now, {
    alwaysOpen: isBybitBroker(input.broker),
  });
  const decisionInputs = input.row?.decisionInputs || null;
  if (!symbol) return { symbol: "", placed: false, reason: "symbol_required" };
  if (!decisionInputs) {
    return {
      symbol,
      placed: false,
      reason: "preopen_data_gap",
      reasons: ["decision_inputs_missing"],
      session,
    };
  }
  const refuse = buyRefusal(symbol, decisionInputs, session, input.row);
  const ctx = { symbol, now, session, refuse, decisionInputs };

  const preflight = buyPreflight(input, ctx);
  if (preflight.refusal) return preflight.refusal;
  const stored = await readStoredBuy(input, ctx);
  if (stored.refusal) return stored.refusal;
  const book = await readBuyBook(input, { ...ctx, row: stored.row });
  if (book.refusal) return withCandidateReadings(book.refusal, stored);
  const sizing = await sizeBuy(input, { ...ctx, stored, book });
  if (sizing.refusal) return sizing.refusal;

  const order = buildBuyOrder({ stored, book, sizing, decisionInputs });
  return submitBuy(input, ctx, {
    stored,
    book,
    order,
    sizing,
    closeGuard: preflight.closeGuard,
  });
}

/** Sell result when no order can be sent; the health text still explains the holding. */
function offlineSellResult(input, { symbol, session, company, thesis, now, accountError }) {
  const health = offlineHealth(input, company, thesis, now);
  if (!accountError) {
    return {
      symbol,
      action: health.action === "SELL" ? "SELL" : health.action || "HOLD",
      placed: false,
      reason: "placement_disabled",
      reasons: health.reasons?.length ? health.reasons : ["thesis_intact"],
      thesis: `${health.reasonText || `${health.action || "HOLD"} ${symbol}.`} Session is not ready, so no order was sent.`,
      session,
      ...checkedPriceFields(health),
      ...(health.readings ? { readings: health.readings } : {}),
    };
  }
  return {
    symbol,
    action: "HOLD",
    placed: false,
    reason: "account_unavailable",
    reasons: [...new Set([...(health.reasons || []), "account_unavailable"])],
    thesis: `${health.reasonText || `HOLD ${symbol}.`} Account read failed, so no order was sent.`,
    error: errorText(accountError.error),
    session,
    ...checkedPriceFields(health),
  };
}

/** The price the stop and target were checked against, for the result and the audit row. */
function checkedPriceFields(health) {
  return {
    ...(health.priceSource ? { priceSource: health.priceSource } : {}),
    ...(health.checkedPrice != null ? { checkedPrice: health.checkedPrice } : {}),
    ...(health.rejectedLivePrice != null ? { rejectedLivePrice: health.rejectedLivePrice } : {}),
  };
}

function reportRejectedLivePrice(symbol, health) {
  if (health.rejectedLivePrice == null) return;
  logger.business("[agent] Live price not used for the stop check", {
    action: "livePriceRejected",
    reason: "live_price_far_from_stored",
    symbol,
    livePrice: health.rejectedLivePrice,
    storedPrice: health.checkedPrice,
  });
}

/** Reads the company, thesis, and account, then the live holding health. */
async function readSellCase(input, ctx) {
  const { symbol, now, session } = ctx;
  let company = null;
  try {
    company = await loadSingleCompanyFromDeepDive(input.provider, symbol);
  } catch (error) {
    const result = {
      symbol,
      action: "HOLD",
      placed: false,
      reason: "company_unread",
    };
    return { result: { ...result, error: errorText(error), session } };
  }
  const thesis = await loadSellThesis(input, symbol);
  if (!input.allowOrderPlacement) {
    return { result: offlineSellResult(input, { ...ctx, company, thesis }) };
  }
  let portfolio;
  try {
    portfolio = await loadExecutionPortfolio(input);
  } catch (error) {
    const accountError = { error };
    return {
      result: offlineSellResult(input, {
        ...ctx,
        company,
        thesis,
        accountError,
      }),
    };
  }
  const livePos =
    portfolio.positions.find((p) => resolvePositionSymbol(p) === symbol) || input.position;
  const health = evaluateHoldingHealth({
    position: livePos,
    company,
    thesis,
    openOrders: portfolio.openOrders,
    strategy: input.riskLimits?.strategy,
    now,
  });
  reportRejectedLivePrice(symbol, health);
  return { thesis, portfolio, health };
}

/** HOLD (or a working-sell hold): persist a ratcheted stop and explain the hold. */
async function holdOpenPosition(input, { symbol, session }, { thesis, health }) {
  await saveRatchetedStop(input, { symbol, health, thesis });
  const brokerStop = await syncBrokerStop(input, { symbol, health });
  const holdReasons = health.reasons.length ? health.reasons : ["thesis_intact"];
  return {
    symbol,
    action: health.action,
    placed: false,
    reason: holdReasons[0],
    reasons: holdReasons,
    thesis: health.reasonText || `HOLD ${symbol}: ${holdReasons[0]}.`,
    session,
    ...checkedPriceFields(health),
    brokerProtected: health.brokerProtected === true,
    ...(brokerStop.reason !== "off" ? { brokerStop } : {}),
    ...(health.skippedExitReasons ? { skippedExitReasons: health.skippedExitReasons } : {}),
    ...(health.readings ? { readings: health.readings } : {}),
  };
}

/** Broken thesis: risk-gate and place the SELL LMT, then journal and start the cooldown. */
async function placeOpenMarketSell(input, { symbol, now, session }, { portfolio, health, thesis }) {
  const refuse = (fields) => ({
    symbol,
    action: "SELL",
    placed: false,
    ...checkedPriceFields(health),
    ...fields,
    reasons: fields.reasons ?? health.reasons,
    thesis: health.reasonText,
    session,
  });
  if (!canPlaceOrders(input.broker)) return refuse({ reason: "broker_unavailable" });
  if (health.limitPrice == null) return refuse({ reason: "no_stored_price" });

  // One exit per name per session: a second SELL inside the window could short the
  // position when both fill (ALD.AU, 2026-12-09: the book read empty after a re-auth).
  const recent = recentExitOrder(thesis, now);
  if (recent) return refuse({ reason: "exit_order_recent", recentExit: recent });

  // A broker stop and target still work the shares: cancel them, confirm on a fresh
  // read that none remain, then sell. Anything less could leave a child that later
  // sells shares already sold (a short).
  let book = portfolio;
  if (Array.isArray(health.cancelOrderIds) && health.cancelOrderIds.length > 0) {
    const cleared = await cancelProtectiveOrders(input, { symbol, health });
    if (!cleared.ok) return refuse({ reason: cleared.reason, cancel: cleared });
    book = cleared.portfolio;
  }

  const { order, risk } = buildSellOrder(input, {
    symbol,
    health,
    portfolio: book,
    now,
  });
  if (!risk.allowed) return refuse({ reason: "risk_gate", reasons: risk.reasons });

  let fill;
  try {
    fill = await placeWithGateway503Retry(() => input.broker.placeOrder(order), {
      symbol,
      side: "SELL",
    });
  } catch (error) {
    if (!isGateway503(error)) throw error;
    return {
      symbol,
      action: "SELL",
      placed: false,
      reason: "gateway_503",
      error: error?.message || "IBKR gateway 503",
      thesis: health.reasonText,
    };
  }
  await recordSellAfterFill(input, { symbol, health, now });
  return {
    symbol,
    action: "SELL",
    placed: true,
    reason: "placed",
    reasons: health.reasons,
    thesis: health.reasonText,
    session,
    order,
    fill,
    ...checkedPriceFields(health),
    ...(health.readings ? { readings: health.readings } : {}),
  };
}

/**
 * Evaluate one held long position when its exchange is open and place a risk-gated
 * SELL LMT exit if stored Buydy metrics or stop/target levels broke the thesis.
 *
 * @param {{
 *   position: object,
 *   broker: object,
 *   provider?: object,
 *   allowOrderPlacement?: boolean,
 *   riskLimits?: object,
 *   thesis?: object|null,
 *   loadThesis?: (symbol: string) => Promise<object|null>,
 *   saveThesis?: (thesis: object) => Promise<unknown>,
 *   now?: Date,
 * }} input
 */
export async function executeOpenMarketSell(input = {}) {
  const now = input.now instanceof Date ? input.now : new Date();
  const symbol = resolvePositionSymbol(input.position);
  const heldQty = resolvePositionQuantity(input.position);
  if (!symbol || heldQty <= 0) {
    return {
      symbol: symbol || "",
      action: "NONE",
      placed: false,
      reason: "position_not_held",
    };
  }
  const bybitBroker = isBybitBroker(input.broker);
  const session = symbolExchangeSession(symbol, now, {
    alwaysOpen: bybitBroker,
  });
  if (!bybitBroker && (!session.known || session.isOpen !== true)) {
    return {
      symbol,
      action: "WAIT",
      placed: false,
      reason: "exchange_session_closed",
      session,
    };
  }

  const sellCase = await readSellCase(input, { symbol, now, session });
  if (sellCase.result) return sellCase.result;
  if (sellCase.health.action !== "SELL")
    return holdOpenPosition(input, { symbol, session }, sellCase);
  return placeOpenMarketSell(input, { symbol, now, session }, sellCase);
}
