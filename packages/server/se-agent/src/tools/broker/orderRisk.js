import { LOCAL_OWNER_USER_ID } from "../../context/agentExecutionContext.js";
import {
  evaluateEntryDecision,
  mergeEntryIntoRisk,
} from "../../decisions/evaluateEntryDecision.js";
import {
  computePortfolioBudget,
  loadBrokerPortfolioSnapshot,
} from "../../decisions/portfolioManager.js";
import { evaluateOrderRisk } from "../../execution/riskGate.js";

/** Portfolio budget for one broker snapshot under the caller's risk limits. */
export function snapshotBudget({ account, positions, openOrders }, context) {
  return computePortfolioBudget({
    account,
    positions,
    openOrders,
    riskLimits: context?.riskLimits || {},
    fallbackEquityUsd: context?.riskLimits?.accountEquityUsd ?? null,
  });
}

/** The caller's risk limits with the live book (equity, deployed cash, counts) filled in. */
export async function portfolioRiskLimits(broker, context) {
  const snapshot = await loadBrokerPortfolioSnapshot(broker);
  const { positions, openOrders } = snapshot;
  const budget = snapshotBudget(snapshot, context);
  return {
    ...(context?.riskLimits || {}),
    accountEquityUsd: budget.equityUsd ?? context?.riskLimits?.accountEquityUsd,
    deployedUsd: budget.deployedUsd,
    workingBuyUsd: budget.workingBuyUsd,
    positionCount: budget.positionCount,
    workingBuyCount: budget.workingBuyCount,
    positions,
    openOrders,
  };
}

/** Risk gate for one order. A BUY also runs the entry gates and merges their verdict. */
export async function riskWithEntry({ broker, provider }, order, context) {
  const limits = await portfolioRiskLimits(broker, context);
  let risk = evaluateOrderRisk(order, limits);
  if (String(order.side || "").toUpperCase() === "BUY") {
    const entry = await evaluateEntryDecision({
      order,
      broker,
      provider,
      userId: context?.userId || LOCAL_OWNER_USER_ID,
      limits,
    });
    risk = mergeEntryIntoRisk(risk, entry);
  }
  return risk;
}
