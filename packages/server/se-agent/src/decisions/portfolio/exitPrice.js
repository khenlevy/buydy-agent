import { localAmountToUsd } from "@buydy/se-ibkr";
import { finitePositive } from "../../shared/numbers.js";

/**
 * A live price further than this from the stored close is not used: a gap that wide points to a
 * unit error (pence read as pounds, a wrong currency rate) more often than to a market move.
 */
export const MAX_LIVE_PRICE_GAP = 0.3;

/**
 * The broker's live per-share price in USD, the unit the stop and the target are kept in.
 * A foreign row needs both its native price and its rate; without them its unit is not known.
 */
function liveUsdPrice(position, currency) {
  if (!currency || currency === "USD") {
    return finitePositive(position.marketPrice ?? position.mkt);
  }
  return finitePositive(
    localAmountToUsd(finitePositive(position.nativeMarketPrice), currency, position.fxToUsd)
  );
}

/**
 * The price the stop and the target are checked against: the broker's live price, or the stored
 * close when the live one is missing or too far from it. IBKR sends no time with a position's
 * price, so its age cannot be checked.
 *
 * @param {{ position: object, currency: string, storedPrice: number|null }} input
 * @returns {{ price: number|null, source: "broker"|"stored"|null, rejectedLivePrice: number|null }}
 */
export function resolveExitPrice({ position, currency, storedPrice }) {
  const live = liveUsdPrice(position, currency);
  if (storedPrice == null) {
    // Nothing to compare a converted price with, so only a USD price is trusted alone.
    const usable = !currency || currency === "USD" ? live : null;
    return { price: usable, source: usable == null ? null : "broker", rejectedLivePrice: null };
  }
  if (live == null) return { price: storedPrice, source: "stored", rejectedLivePrice: null };
  if (Math.abs(live / storedPrice - 1) > MAX_LIVE_PRICE_GAP) {
    return { price: storedPrice, source: "stored", rejectedLivePrice: live };
  }
  return { price: live, source: "broker", rejectedLivePrice: null };
}
