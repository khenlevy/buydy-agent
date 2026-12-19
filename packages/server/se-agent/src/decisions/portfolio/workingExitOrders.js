import { upperText } from "../../shared/text.js";
import { resolvePositionSymbol } from "./positionReadings.js";

function orderTypeText(ord) {
  return upperText(ord?.orderType || ord?.origOrderType || ord?.type || "");
}

function tifText(ord) {
  return upperText(ord?.timeInForce || ord?.tif || "");
}

/**
 * A working SELL that protects a long rather than exiting it now: a stop (STP, STOP,
 * STOP_LIMIT, TRAIL) of any duration, or a GTC limit (the bracket take-profit child).
 * A DAY limit SELL is an exit already in flight.
 *
 * @param {object} ord mapped open-order row
 */
export function isProtectiveExitOrder(ord) {
  if (upperText(ord?.side) !== "SELL") return false;
  const type = orderTypeText(ord);
  if (/STP|STOP|TRAIL/.test(type)) return true;
  if (ord?.parentId != null && String(ord.parentId).trim() !== "") return true;
  return tifText(ord) === "GTC";
}

function orderIdOf(ord) {
  const id = ord?.ibkrOrderId ?? ord?.orderId ?? ord?.order_id ?? null;
  return id == null || String(id).trim() === "" ? null : String(id);
}

/**
 * Working SELL orders on one symbol, split into broker-side protection (stop and target)
 * and exits already in flight. Protection carries the order ids a thesis exit cancels first.
 *
 * @param {object[]|undefined} openOrders
 * @param {string} symbol
 * @returns {{ protective: object[], inFlight: object[], protectiveIds: string[], stopOrder: object|null }}
 */
export function classifyWorkingSellOrders(openOrders, symbol) {
  const want = upperText(symbol);
  const sells = (Array.isArray(openOrders) ? openOrders : []).filter(
    (ord) => upperText(ord?.side) === "SELL" && resolvePositionSymbol(ord) === want
  );
  const protective = sells.filter(isProtectiveExitOrder);
  const inFlight = sells.filter((ord) => !isProtectiveExitOrder(ord));
  const stopOrder = protective.find((ord) => /STP|STOP/.test(orderTypeText(ord))) || null;
  return {
    protective,
    inFlight,
    protectiveIds: protective.map(orderIdOf).filter(Boolean),
    stopOrder,
  };
}
