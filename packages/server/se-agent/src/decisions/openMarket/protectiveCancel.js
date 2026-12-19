import { classifyWorkingSellOrders } from "../portfolio/workingExitOrders.js";
import { errorText, loadExecutionPortfolio } from "./executionContext.js";

/** IBKR answers a cancel of an order that already ended with "doesn't exist"; that is cleared. */
function alreadyGone(error) {
  return /doesn'?t exist|not found|already (cancel|fill)/i.test(errorText(error));
}

/**
 * Cancel the broker stop and target on one holding, then re-read the order book.
 * `ok` only when the fresh read shows no protective SELL left on the symbol.
 * Every refusal leaves the shares held; the next pass tries again.
 *
 * @param {{ broker: object, riskLimits?: object }} input
 * @param {{ symbol: string, health: { cancelOrderIds: string[] } }} ctx
 * @returns {Promise<{ ok: boolean, reason?: string, cancelled: string[], failed: Array<{ orderId: string, error: string }>, remaining?: string[], portfolio?: object }>}
 */
export async function cancelProtectiveOrders(input, { symbol, health }) {
  const cancelled = [];
  const failed = [];
  if (typeof input.broker?.cancelOrder !== "function") {
    return {
      ok: false,
      reason: "protective_cancel_unsupported",
      cancelled,
      failed,
    };
  }
  for (const orderId of health.cancelOrderIds) {
    try {
      await input.broker.cancelOrder(orderId, { buydySymbol: symbol });
      cancelled.push(orderId);
    } catch (error) {
      if (alreadyGone(error)) cancelled.push(orderId);
      else failed.push({ orderId, error: errorText(error) });
    }
  }
  if (failed.length) {
    return { ok: false, reason: "protective_cancel_failed", cancelled, failed };
  }
  let portfolio;
  try {
    portfolio = await loadExecutionPortfolio(input);
  } catch (error) {
    return {
      ok: false,
      reason: "protective_cancel_unconfirmed",
      cancelled,
      failed: [{ orderId: "*", error: errorText(error) }],
    };
  }
  const left = classifyWorkingSellOrders(portfolio.openOrders, symbol);
  if (left.protective.length || left.inFlight.length) {
    return {
      ok: false,
      reason: "protective_cancel_pending",
      cancelled,
      failed,
      remaining: [...left.protectiveIds],
    };
  }
  return { ok: true, cancelled, failed, portfolio };
}
