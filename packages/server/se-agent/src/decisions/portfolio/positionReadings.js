import { fxFromBaseAndLocal, localAmountToUsd } from "@buydy/se-ibkr";
import { positionIdentity } from "../bookCheck.js";
import { finitePositive } from "../../shared/numbers.js";
import { upperText } from "../../shared/text.js";

/** Symbol of a broker position or order row. A missing row (`null`) reads as `""`. */
export function resolvePositionSymbol(row) {
  const safe = row ?? {};
  const id = positionIdentity(safe);
  if (id.symbol) return id.symbol;
  return upperText(safe.buydySymbol || safe.symbol);
}

/** Held quantity. A missing row (`null`, e.g. a `find` miss) reads as 0 instead of throwing. */
export function resolvePositionQuantity(row) {
  return finitePositive(row?.quantity ?? row?.qty) || 0;
}

/**
 * True for a row the broker still lists at quantity 0. IBKR keeps a sold stock in its position
 * list for days. A row with no quantity is not known to be sold.
 */
export function isSoldOut(row) {
  const quantity = row?.quantity ?? row?.qty;
  return quantity != null && quantity !== "" && Number(quantity) === 0;
}

/** Per-share USD price fields in the order a broker row is trusted. */
function usdPerSharePrice(row) {
  return (
    finitePositive(
      row.usdMarketPrice ??
        row.usdLimitPrice ??
        row.marketPrice ??
        row.mkt ??
        row.avgPrice ??
        row.avgCostPrice ??
        row.avgCost ??
        row.avg
    ) || 0
  );
}

/** A foreign row converts through its FX rate or reads 0; a local price is never treated as USD. */
function foreignPositionValueUsd(row, currency) {
  const nativeValue = finitePositive(row.nativeMarketValue ?? row.mktValue);
  const statedUsd = finitePositive(row.marketValueUsd ?? row.baseMktValue);
  const fx =
    finitePositive(row.fxToUsd) ||
    fxFromBaseAndLocal(nativeValue, statedUsd) ||
    fxFromBaseAndLocal(nativeValue, row.marketValue);
  const converted = localAmountToUsd(nativeValue ?? row.marketValue, currency, fx);
  return converted != null ? converted : 0;
}

export function resolvePositionValueUsd(input) {
  const row = input ?? {};
  const currency = upperText(row.currency);
  if (currency && currency !== "USD") return foreignPositionValueUsd(row, currency);
  const statedUsd = finitePositive(row.marketValueUsd ?? row.baseMktValue);
  if (statedUsd != null) return statedUsd;
  const mv = finitePositive(row.marketValue);
  if (mv != null) return mv;
  return resolvePositionQuantity(row) * usdPerSharePrice(row);
}
