// Order notional for the entry checks: the order's own qty x price, else the book's next-trade cap.
import { computePortfolioBudget } from "../portfolioManager.js";

function orderNotional(order = {}) {
  const qty = Number(order.quantity);
  const price = Number(order.limitPrice ?? order.price);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) return null;
  return qty * price;
}

/** Account equity used by the concentration check: net liquidation, else cash, else the limit. */
export function entryEquityUsd(account, limits) {
  return (
    Number(account.netLiquidationUsd) || Number(account.cash) || Number(limits.accountEquityUsd)
  );
}

/**
 * @param {{ order: object, account: object, positions: object[], openOrders: object[], limits: object }} input
 * @returns {number|null}
 */
export function entryNotionalUsd({ order, account, positions, openOrders, limits }) {
  const explicit = orderNotional(order);
  if (explicit != null) return explicit;
  const budget = computePortfolioBudget({
    account,
    positions,
    openOrders,
    riskLimits: limits,
    fallbackEquityUsd: null,
  });
  return budget && budget.nextTradeCapUsd > 0 ? budget.nextTradeCapUsd : null;
}
