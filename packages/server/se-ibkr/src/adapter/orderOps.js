import { ibkrError } from "../shared/ibkrError.js";
import { upperTrim } from "../shared/text.js";
import { alignOrderToContractRules } from "../safety/alignOrderToContractRules.js";
import { contractQuoteCurrency, contractUnitFactor } from "../safety/currencyUnits.js";
import {
  SNAPSHOT_FIELD_AVAILABILITY,
  limitMatchesLiveQuote,
  reconcileOrderWithMarketSnapshot,
} from "../safety/marketSnapshot.js";
import { isPriceBandWarningOnly } from "../safety/orderReplyClassifier.js";
import { asWhatIfPermissionError, assertWhatIfEligibleForOrder } from "../safety/whatIfErrors.js";
import {
  asVenueRefusalError,
  assertOrderResponseAccepted,
  redactIbkrMessage,
} from "../safety/venueRefusal.js";
import { buildIbkrOrderPayload } from "./buildIbkrOrderPayload.js";
import { confirmOrderRepliesExclusive } from "./orderReplies.js";

const ORDER_ACTION = Object.freeze({ isOrderAction: true });
const ALLOW_ALL_RISK = () => ({ allowed: true, reasons: [] });

function isPositiveConid(conid) {
  return Number.isFinite(conid) && conid > 0;
}

/** Payload for `order` with the aligned size/prices (and an optional client order id override). */
function buildAlignedPayload({ accountId, conid, order, aligned, clientOrderId }) {
  return buildIbkrOrderPayload({
    accountId,
    conid,
    order: {
      ...order,
      ...(clientOrderId !== undefined ? { clientOrderId } : {}),
      quantity: aligned.quantity,
      limitPrice: aligned.limitPrice,
      stopLossPrice: aligned.stopLossPrice,
      takeProfitPrice: aligned.takeProfitPrice,
    },
  });
}

/**
 * Preview (`/orders/whatif`) and placement (`/orders`) for the broker adapter.
 * Both share conid resolution, contract alignment and live-quote reconciliation;
 * placement adds the duplicate/hourly guard, a what-if preflight and the exclusive
 * order + reply lock.
 *
 * @param {object} ctx adapter context built by `createIbkrBrokerAdapter`
 */
export function createOrderOps(ctx) {
  const {
    accountId,
    tradingMode,
    circuit,
    pacer,
    orderGuard,
    http,
    primer,
    marketData,
    fx,
    conidToUsdPrice,
    rememberConidSymbol,
    readCache,
    usingCustomFetch,
    autoConfirmOrderWarnings,
    maxSharesPerOrder,
    logger,
  } = ctx;
  const evaluateRisk = ctx.evaluateRisk || ALLOW_ALL_RISK;
  const riskLimits = ctx.riskLimits;
  const whatIfPath = `/iserver/account/${encodeURIComponent(accountId)}/orders/whatif`;
  const ordersPath = `/iserver/account/${encodeURIComponent(accountId)}/orders`;

  /** Numeric conid from the order, else via `adapter.resolveInstrumentConid` (NaN if unresolved). */
  async function resolveOrderConid(adapter, order) {
    const symUpper = upperTrim(order.buydySymbol || order.symbol);
    let conid = Number(order.conid);
    if (!isPositiveConid(conid)) {
      const resolved = await adapter.resolveInstrumentConid(symUpper, {
        isin: order.isin,
        currency: order.priceCurrency || order.currency,
        ...(order.identity ? { identity: order.identity } : {}),
      });
      conid = Number(resolved.conid);
    } else if (symUpper) {
      rememberConidSymbol(conid, symUpper);
    }
    return { symUpper, conid };
  }

  async function alignToContract(order, conid) {
    const isBuy = String(order.side || "BUY").toUpperCase() === "BUY";
    const contractInfo = await marketData.fetchContractInfo(conid, isBuy);
    const baseAligned = alignOrderToContractRules(order, contractInfo, {
      accountId,
      maxSharesPerOrder,
    });
    return { contractInfo, baseAligned };
  }

  async function anchorToLiveQuote(order, conid, baseAligned, contractInfo) {
    await primer.ensureIserverAccountsPrimed();
    const snapRow = await marketData.warmMarketSnapshot(conid);
    return reconcileOrderWithMarketSnapshot(baseAligned, snapRow, contractInfo, {
      side: order.side,
      maxSharesPerOrder,
    });
  }

  /**
   * Remember the order's USD reference price for this conid and, when the contract
   * currency is known, the USD/native FX it implies.
   */
  function recordUsdReference(order, conid, contractInfo, aligned) {
    const { currency, limitPrice } = aligned;
    const nativeLimitPrice =
      limitPrice * contractUnitFactor(contractQuoteCurrency(contractInfo), currency);
    const usdRefPx = Number(order.limitPrice ?? order.price);
    if (!(Number.isFinite(usdRefPx) && usdRefPx > 0)) return;
    conidToUsdPrice.set(conid, usdRefPx);
    if (currency && nativeLimitPrice > 0) {
      fx.set(currency, usdRefPx / nativeLimitPrice);
    }
  }

  async function postWhatIf(payload, symbolLabel) {
    try {
      return await http.requestIbkr(
        whatIfPath,
        { method: "POST", body: JSON.stringify(payload) },
        ORDER_ACTION
      );
    } catch (error) {
      throw asWhatIfPermissionError(error, symbolLabel);
    }
  }

  async function previewOrder(adapter, order) {
    orderGuard.validateOrderShape(order);
    circuit.assertRequestAllowed("/iserver/account/orders/whatif", ORDER_ACTION);
    const risk = evaluateRisk(order, riskLimits);
    if (!risk.allowed) {
      return { simulated: true, risk, order, whatIf: null };
    }

    await primer.ensurePortfolioAccountsPrimed(true);
    const { conid } = await resolveOrderConid(adapter, order);
    if (!isPositiveConid(conid)) {
      return {
        simulated: true,
        risk: { allowed: false, reasons: ["conid_unresolved"] },
        order,
        whatIf: null,
      };
    }

    const { contractInfo, baseAligned } = await alignToContract(order, conid);
    const aligned = await anchorToLiveQuote(order, conid, baseAligned, contractInfo);
    recordUsdReference(order, conid, contractInfo, baseAligned);

    const payload = buildAlignedPayload({
      accountId,
      conid,
      order,
      aligned,
      clientOrderId: `whatif_${conid}_${Date.now().toString(36)}`,
    });
    const whatIf = await postWhatIf(payload, String(order.buydySymbol || order.symbol || ""));

    return { simulated: true, risk, conid, aligned, order, whatIf };
  }

  function assertPlaceRiskAllowed(order) {
    const risk = evaluateRisk(order, riskLimits);
    if (!risk.allowed) {
      throw ibkrError(
        `IBKR order rejected by riskGate: ${risk.reasons.join(",")}`,
        undefined,
        400,
        { risk }
      );
    }
  }

  /** What-if preflight before a real order. Skipped with a custom fetch (tests). */
  async function preflightWhatIf(order, conid, aligned, symUpper) {
    if (usingCustomFetch) return;
    const payload = buildAlignedPayload({
      accountId,
      conid,
      order,
      aligned,
      clientOrderId: `wi_${conid}_${Date.now().toString(36)}`,
    });
    const whatIf = await postWhatIf(payload, symUpper || String(conid));
    assertWhatIfEligibleForOrder(whatIf, symUpper || String(conid));
  }

  function logPlacingOrder({ order, symUpper, conid, aligned, baseAligned }) {
    logger.business("[ibkr] placing-order", {
      accountId,
      tradingMode,
      buydySymbol: symUpper,
      conid,
      side: order.side,
      quantity: aligned.quantity,
      nativeCurrency: aligned.currency,
      eodNativePrice: baseAligned.limitPrice,
      nativeLimitPrice: aligned.limitPrice,
      snapshotAnchored: Boolean(aligned.snapshotAnchored),
      snapshotQuote: aligned.snapshotQuote || null,
      nativeStopLossPrice: aligned.stopLossPrice,
      nativeTakeProfitPrice: aligned.takeProfitPrice,
      singleLegOnly: aligned.singleLegOnly,
      usdLimitPrice: order.limitPrice ?? null,
    });
  }

  /** `POST /orders` and every reply confirmation inside one exclusive pacer lock. */
  function submitOrderExclusive(payload, order, replyOptions = {}) {
    return pacer.runExclusive(async (pacedStep) => {
      await primer.ensureIserverAccountsPrimed(pacedStep);
      const initialResponse = await pacedStep(ordersPath, "POST", () =>
        http.executeRawHttp(
          ordersPath,
          { method: "POST", body: JSON.stringify(payload) },
          ORDER_ACTION
        )
      );
      return confirmOrderRepliesExclusive({
        pacedStep,
        executeRawHttp: http.executeRawHttp,
        initialResponse,
        logContext: { accountId, tradingMode },
        autoConfirmOrderWarnings,
        priceValidatedByBuydy: order.priceValidatedByBuydy === true,
        ...replyOptions,
        logger,
      });
    });
  }

  /**
   * IBKR stopped a buy on its 3% price prompt (o163) and nothing was placed. Read a fresh quote,
   * send once more at that price, and accept a second o163 only when the limit is within 1% of
   * IBKR's own real-time price. Without a real-time quote the refusal stands. The quote is read
   * between the two sends, never inside the reply lock, where another request cancels the order.
   */
  async function resubmitAtLiveQuote({
    refusal,
    order,
    symUpper,
    conid,
    baseAligned,
    contractInfo,
  }) {
    const row = await marketData.warmMarketSnapshot(conid, { fresh: true });
    const aligned = reconcileOrderWithMarketSnapshot(baseAligned, row, contractInfo, {
      side: order.side,
      maxSharesPerOrder,
    });
    const matches = limitMatchesLiveQuote(aligned.limitPrice, row);
    logger.business("[ibkr] price-band-retry", {
      action: "priceBandRetry",
      reason: matches ? "limit_matches_live_quote" : "no_matching_live_quote",
      buydySymbol: symUpper,
      conid,
      nativeLimitPrice: aligned.limitPrice,
      snapshotQuote: aligned.snapshotQuote,
      availability: row?.[SNAPSHOT_FIELD_AVAILABILITY] ?? null,
    });
    if (!matches) throw refusal;
    orderGuard.assertUnderHourlyCap();
    orderGuard.recordOrderAttempt(order, conid);
    const clientOrderId = `buydy_${conid}_${Date.now().toString(36)}_r`;
    const payload = buildAlignedPayload({ accountId, conid, order, aligned, clientOrderId });
    const response = await submitOrderExclusive(payload, order, { limitMatchesLiveQuote: true });
    return { response, aligned };
  }

  /** Send the order; a buy stopped only by the 3% price prompt gets one retry at a fresh quote. */
  async function sendOrder(input) {
    const { order, conid, aligned } = input;
    try {
      const payload = buildAlignedPayload({ accountId, conid, order, aligned });
      return { response: await submitOrderExclusive(payload, order), aligned };
    } catch (error) {
      const isBuy = upperTrim(order.side) === "BUY";
      if (!isBuy || !isPriceBandWarningOnly(error?.warningVerdict)) throw error;
      return resubmitAtLiveQuote({ ...input, refusal: error });
    }
  }

  function shapeOrderReceipt({ order, response, symUpper, conid, aligned }) {
    const firstResp = Array.isArray(response) ? response[0] : response;
    const rawStatus = String(firstResp?.order_status || "submitted");
    return {
      broker: `ibkr-${tradingMode}`,
      accountId,
      conid,
      orderId: firstResp?.order_id || firstResp?.orderId || null,
      buydySymbol: symUpper,
      side: String(order.side).toUpperCase(),
      orderType: "LMT",
      quantity: aligned.quantity,
      limitPrice: aligned.limitPrice,
      currency: aligned.currency,
      usdLimitPrice: Number(order.limitPrice ?? order.price) || null,
      stopLossPrice: aligned.stopLossPrice,
      takeProfitPrice: aligned.takeProfitPrice,
      status: rawStatus.toLowerCase().includes("fill") ? "filled" : "submitted",
      createdAt: new Date(),
      ibkrResponse: response,
    };
  }

  async function placeOrder(adapter, order) {
    orderGuard.assertCanSubmitOrder(order, order.conid);
    circuit.assertRequestAllowed("/iserver/account/orders", ORDER_ACTION);
    assertPlaceRiskAllowed(order);

    await primer.ensurePortfolioAccountsPrimed(true);
    const { symUpper, conid } = await resolveOrderConid(adapter, order);
    if (!isPositiveConid(conid)) {
      throw ibkrError(
        `Unable to resolve IBKR conid for ${order.buydySymbol || order.symbol}`,
        "IBKR_CONID_UNRESOLVED",
        400
      );
    }
    orderGuard.assertCanSubmitOrder(order, conid);

    const { contractInfo, baseAligned } = await alignToContract(order, conid);
    recordUsdReference(order, conid, contractInfo, baseAligned);
    let aligned = await anchorToLiveQuote(order, conid, baseAligned, contractInfo);
    try {
      await preflightWhatIf(order, conid, aligned, symUpper);
    } catch (error) {
      throw asVenueRefusalError(error, symUpper);
    }

    logPlacingOrder({ order, symUpper, conid, aligned, baseAligned });

    // Record before HTTP dispatch so an uncertain network timeout is NEVER retried by force.
    orderGuard.recordOrderAttempt(order, conid);
    readCache.invalidateAll();
    let response;
    try {
      ({ response, aligned } = await sendOrder({
        order,
        symUpper,
        conid,
        aligned,
        baseAligned,
        contractInfo,
      }));
      assertOrderResponseAccepted(response, symUpper);
    } catch (error) {
      const failure = asVenueRefusalError(error, symUpper);
      // Sent, outcome unknown: callers must report this answer and never send the order again.
      if (failure && typeof failure === "object") failure.orderSent = true;
      logger.business("[ibkr] order-send-failed", {
        action: "orderSendFailed",
        reason: failure?.code || "ibkr_order_send_failed",
        buydySymbol: symUpper,
        conid,
        side: order.side,
        statusCode: failure?.statusCode ?? null,
        error: redactIbkrMessage(failure?.message),
      });
      throw failure;
    } finally {
      readCache.invalidateAll();
    }
    return shapeOrderReceipt({ order, response, symUpper, conid, aligned });
  }

  function orderIdText(orderId) {
    const id = String(orderId ?? "").trim();
    if (!/^\d+$/.test(id)) {
      throw ibkrError(`IBKR order id "${id}" is not numeric.`, "IBKR_ORDER_ID_INVALID", 400);
    }
    return id;
  }

  /**
   * `DELETE /iserver/account/{accountId}/order/{orderId}`. Cancels ONE working order,
   * never `-1` (cancel all). Inside the exclusive order lock; never retried by force.
   *
   * @param {string|number} orderId
   * @param {{ buydySymbol?: string }} [meta]
   */
  async function cancelOrder(orderId, meta = {}) {
    const id = orderIdText(orderId);
    circuit.assertRequestAllowed(`${ordersPath}/${id}`, ORDER_ACTION);
    const cancelPath = `/iserver/account/${encodeURIComponent(accountId)}/order/${id}`;
    logger.business("[ibkr] cancel-order", {
      accountId,
      tradingMode,
      orderId: id,
      buydySymbol: meta.buydySymbol || null,
    });
    readCache.invalidateAll();
    const response = await pacer.runExclusive(async (pacedStep) => {
      await primer.ensureIserverAccountsPrimed(pacedStep);
      return pacedStep(cancelPath, "DELETE", () =>
        http.executeRawHttp(cancelPath, { method: "DELETE" }, ORDER_ACTION)
      );
    });
    readCache.invalidateAll();
    if (response?.error) {
      throw ibkrError(`IBKR cancel ${id}: ${response.error}`, "IBKR_CANCEL_REJECTED", 400);
    }
    return { orderId: id, status: "cancel_submitted", ibkrResponse: response };
  }

  /**
   * `POST /iserver/account/{accountId}/order/{orderId}`: raise a working SELL STP to
   * `stopPrice`. Same exclusive lock and reply handling as a new order.
   *
   * @param {{ orderId: string|number, conid: number, quantity: number, stopPrice: number, buydySymbol?: string, priceValidatedByBuydy?: boolean }} input
   */
  async function modifyStopOrder(input = {}) {
    const id = orderIdText(input.orderId);
    const conid = Number(input.conid);
    const quantity = Number(input.quantity);
    const stopPrice = Number(input.stopPrice);
    if (!isPositiveConid(conid) || !(quantity > 0) || !(stopPrice > 0)) {
      throw ibkrError(
        "IBKR modify stop needs conid, quantity and stopPrice.",
        "IBKR_MODIFY_INVALID",
        400
      );
    }
    circuit.assertRequestAllowed(`${ordersPath}/${id}`, ORDER_ACTION);
    const modifyPath = `/iserver/account/${encodeURIComponent(accountId)}/order/${id}`;
    const body = {
      acctId: accountId,
      conid,
      orderType: "STP",
      side: "SELL",
      quantity,
      auxPrice: stopPrice,
      price: stopPrice,
      tif: "GTC",
      outsideRTH: false,
    };
    logger.business("[ibkr] modify-stop", {
      accountId,
      tradingMode,
      orderId: id,
      conid,
      buydySymbol: input.buydySymbol || null,
      stopPrice,
    });
    readCache.invalidateAll();
    const response = await pacer.runExclusive(async (pacedStep) => {
      await primer.ensureIserverAccountsPrimed(pacedStep);
      const initialResponse = await pacedStep(modifyPath, "POST", () =>
        http.executeRawHttp(
          modifyPath,
          { method: "POST", body: JSON.stringify(body) },
          ORDER_ACTION
        )
      );
      return confirmOrderRepliesExclusive({
        pacedStep,
        executeRawHttp: http.executeRawHttp,
        initialResponse,
        logContext: { accountId, tradingMode },
        autoConfirmOrderWarnings,
        priceValidatedByBuydy: input.priceValidatedByBuydy !== false,
        logger,
      });
    });
    readCache.invalidateAll();
    return {
      orderId: id,
      stopPrice,
      status: "modify_submitted",
      ibkrResponse: response,
    };
  }

  return { previewOrder, placeOrder, cancelOrder, modifyStopOrder };
}
