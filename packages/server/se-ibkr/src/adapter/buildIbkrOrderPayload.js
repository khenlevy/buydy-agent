import {
  assertWholeShareQuantity,
  sanitizeIbkrClientOrderId,
} from "../safety/orderSubmissionGuard.js";

/** Attached GTC child leg (STP stop-loss or LMT take-profit) of the parent order. */
function exitLeg({ accountId, conid, parentOrderId }, legFields) {
  return {
    acctId: accountId,
    conid: Number(conid),
    parentId: parentOrderId,
    ...legFields,
    tif: "GTC",
    outsideRTH: false,
  };
}

function isPositivePrice(value) {
  return Number.isFinite(value) && value > 0;
}

/**
 * Build IBKR Client Portal order payload (supports single whole-share LMT order or
 * Server-Side Bracket order with attached STOP loss and/or LMT take-profit).
 * Enforces integer whole shares >= 1 per IBKR Client Portal Gateway rules.
 *
 * @param {Object} params
 * @param {string} params.accountId
 * @param {number} params.conid
 * @param {Object} params.order
 */
export function buildIbkrOrderPayload({ accountId, conid, order }) {
  const side = String(order.side || "").toUpperCase();
  const exitSide = side === "BUY" ? "SELL" : "BUY";
  const quantity = assertWholeShareQuantity(order.quantity);
  const limitPrice = Number(order.limitPrice ?? order.price);
  const tif = String(order.tif || "DAY").toUpperCase();
  const parentOrderId = sanitizeIbkrClientOrderId(order.clientOrderId, conid);
  const leg = { accountId, conid, parentOrderId };

  const orders = [
    {
      acctId: accountId,
      conid: Number(conid),
      cOID: parentOrderId,
      orderType: "LMT",
      side,
      quantity,
      price: limitPrice,
      tif,
      outsideRTH: false,
    },
  ];

  const stopLossPrice = Number(order.stopLossPrice);
  if (isPositivePrice(stopLossPrice)) {
    orders.push(
      exitLeg(leg, {
        orderType: "STP",
        side: exitSide,
        quantity,
        auxPrice: stopLossPrice,
      })
    );
  }

  const takeProfitPrice = Number(order.takeProfitPrice);
  if (isPositivePrice(takeProfitPrice)) {
    orders.push(
      exitLeg(leg, {
        orderType: "LMT",
        side: exitSide,
        quantity,
        price: takeProfitPrice,
      })
    );
  }

  return { orders };
}
