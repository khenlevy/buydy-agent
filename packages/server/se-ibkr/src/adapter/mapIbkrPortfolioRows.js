import { mapIbkrContractToBuydySymbol } from "../config.js";
import { fxFromBaseAndLocal, localAmountToUsd } from "../currencyUsd.js";
import { upperTrim } from "../shared/text.js";

/** Open-order statuses that are no longer working at IBKR. */
const TERMINAL_ORDER_STATUSES = new Set(["Cancelled", "Inactive", "Filled", "Rejected"]);

function currencyOf(row) {
  return upperTrim(row.currency) || null;
}

function isUsdOrBlank(curr) {
  return !curr || curr === "USD";
}

export function isWorkingOpenOrder(row) {
  return !TERMINAL_ORDER_STATUSES.has(String(row?.status || "").trim());
}

/**
 * One `/iserver/account/orders` row in Buydy shape. The USD limit uses the FX book, then
 * the USD reference price recorded when the order was placed.
 *
 * @param {object} row
 * @param {{ conidToSymbol: Map<number,string>, fx: { lookup: Function }, conidToUsdPrice: Map<number,number> }} ctx
 */
export function mapIbkrOpenOrderRow(row, { conidToSymbol, fx, conidToUsdPrice }) {
  const conidNum = Number(row.conid) || null;
  const sym = mapIbkrContractToBuydySymbol(row, conidToSymbol);
  const rawPx = Number(row.price || row.auxPrice || 0) || null;
  const curr = currencyOf(row);
  const rate = fx.lookup(curr);
  const usdLimitPrice =
    localAmountToUsd(rawPx, curr || "USD", curr && curr !== "USD" ? rate : undefined) ??
    (conidNum && conidToUsdPrice.has(conidNum) ? conidToUsdPrice.get(conidNum) : null);
  return {
    conid: conidNum,
    ibkrOrderId: row.orderId || row.order_id || null,
    buydySymbol: sym,
    symbol: sym,
    side: row.side || null,
    quantity: Number(row.remainingQuantity ?? row.totalSize ?? row.quantity ?? 0),
    limitPrice: rawPx,
    usdLimitPrice,
    currency: curr,
    status: row.status || "working",
    placedAt: row.lastExecutionTime || null,
    // Raw order shape, so the agent can tell a bracket stop/target from an exit in flight.
    orderType: row.orderType || row.origOrderType || null,
    timeInForce: row.timeInForce || row.tif || null,
    auxPrice: Number(row.auxPrice) > 0 ? Number(row.auxPrice) : null,
    parentId: row.parentId ?? row.parent_id ?? null,
    orderRef: row.order_ref || row.orderRef || null,
  };
}

/** True when a non-USD position has neither a ledger rate nor a positive base market value. */
export function positionNeedsLedgerFx(pos, fx) {
  const c = upperTrim(pos?.currency);
  return Boolean(c && c !== "USD" && !fx.has(c) && !(Number(pos?.baseMktValue) > 0));
}

/**
 * USD value of a base-or-local field pair: base for USD rows, converted local otherwise
 * (null when the local amount or rate cannot be read).
 */
function usdField({ curr, base, local, pairFx, fallbackFx }) {
  if (isUsdOrBlank(curr)) return Number(base ?? local ?? 0);
  return localAmountToUsd(local, curr, pairFx || fallbackFx);
}

/**
 * One `/portfolio/{id}/positions/0` row in Buydy shape (USD values, native values kept).
 *
 * @param {object} pos
 * @param {{ conidToSymbol: Map<number,string>, fx: { lookup: Function } }} ctx
 */
export function mapIbkrPositionRow(pos, { conidToSymbol, fx }) {
  const conidNum = Number(pos.conid);
  const pinned = Number.isFinite(conidNum) && conidToSymbol.has(conidNum);
  const sym = mapIbkrContractToBuydySymbol(pos, conidToSymbol);
  const curr = currencyOf(pos);
  const ledgerFx = fx.lookup(curr);
  const rawMktVal = Number(pos.mktValue || 0);
  const impliedFx = fxFromBaseAndLocal(rawMktVal, Number(pos.baseMktValue));
  const rate =
    Number.isFinite(Number(ledgerFx)) && Number(ledgerFx) > 0 ? Number(ledgerFx) : impliedFx;
  const fxToUsd = curr && curr !== "USD" ? rate : 1;
  const marketValueUsd = localAmountToUsd(rawMktVal, curr || "USD", fxToUsd);
  const avgPrice = usdField({
    curr,
    base: pos.baseAvgPrice,
    local: pos.avgPrice,
    pairFx: fxFromBaseAndLocal(pos.avgPrice, pos.baseAvgPrice),
    fallbackFx: rate,
  });
  const marketPrice = usdField({
    curr,
    base: pos.baseMktPrice,
    local: pos.mktPrice,
    pairFx: fxFromBaseAndLocal(pos.mktPrice, pos.baseMktPrice),
    fallbackFx: rate,
  });
  const unrealizedPnl = usdField({
    curr,
    base: pos.baseUnrealizedPnl,
    local: pos.unrealizedPnl,
    pairFx: fxFromBaseAndLocal(pos.unrealizedPnl, pos.baseUnrealizedPnl),
    fallbackFx: rate,
  });
  const realizedPnl =
    pos.baseRealizedPnl == null && pos.realizedPnl == null
      ? null
      : usdField({
          curr,
          base: pos.baseRealizedPnl,
          local: pos.realizedPnl,
          pairFx: fxFromBaseAndLocal(pos.realizedPnl, pos.baseRealizedPnl),
          fallbackFx: rate,
        });
  return {
    conid: pos.conid,
    buydySymbol: sym,
    symbol: sym,
    quantity: Number(pos.position || 0),
    avgPrice,
    marketPrice,
    nativeAvgPrice: Number(pos.avgPrice || 0),
    nativeMarketPrice: Number(pos.mktPrice || 0),
    nativeMarketValue: Number.isFinite(rawMktVal) ? rawMktVal : null,
    marketValue: marketValueUsd,
    marketValueUsd,
    fxToUsd,
    unrealizedPnl,
    realizedPnl: Number.isFinite(realizedPnl) ? realizedPnl : null,
    currency: curr,
    mappedBy: pinned ? "conid" : "ticker",
  };
}
