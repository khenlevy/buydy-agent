import { computePortfolioBudget, loadBrokerPortfolioSnapshot } from "../portfolioManager.js";

/** Equity used only when the broker has no account summary method (paper adapters). */
export const FALLBACK_EQUITY_USD = 100_000;

const brokerKind = (broker) => String(broker?.kind || "");
export const isBybitBroker = (broker) => brokerKind(broker).startsWith("bybit-");
export const isIbkrBroker = (broker) => brokerKind(broker).startsWith("ibkr-");
export const errorText = (error) => error?.message || String(error);
export const canPlaceOrders = (broker) =>
  Boolean(broker) && typeof broker.placeOrder === "function";

/** Account read for execution: account errors throw so no order sizes against guessed equity. */
export function loadExecutionPortfolio(input) {
  return loadBrokerPortfolioSnapshot(input.broker, {
    throwOnAccountError: true,
    fallbackStartingCashUsd: Number(input.riskLimits?.accountEquityUsd) || FALLBACK_EQUITY_USD,
  });
}

/** Budget from a snapshot. A strict account (summary method present) never falls back to $100k. */
export function budgetFor({ account, positions, openOrders, strictAccount }, riskLimits) {
  return computePortfolioBudget({
    account,
    positions,
    openOrders,
    riskLimits: riskLimits || {},
    fallbackEquityUsd: strictAccount ? null : FALLBACK_EQUITY_USD,
  });
}

/** Risk-gate limits enriched with the live budget, positions, and working orders. */
export function liveRiskLimits({ riskLimits, budget, positions, openOrders, now, equityUsd }) {
  return {
    ...(riskLimits || {}),
    accountEquityUsd: equityUsd,
    deployedUsd: budget.deployedUsd,
    workingBuyUsd: budget.workingBuyUsd,
    positionCount: budget.positionCount,
    workingBuyCount: budget.workingBuyCount,
    positions,
    openOrders,
    now,
  };
}
