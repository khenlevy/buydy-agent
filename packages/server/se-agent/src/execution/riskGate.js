import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { DEFAULT_LIMITS } from "./riskGate/limits.js";
import { ORDER_RISK_RULES, readOrder } from "./riskGate/orderRiskRules.js";

export { resolveRiskLimitsFromEnv } from "./riskGate/limits.js";
export { evaluatePortfolioHalt } from "./riskGate/portfolioHalt.js";

/**
 * Deterministic pre-broker checks. Never let the LLM bypass this.
 * Rules and their reporting order live in `./riskGate/orderRiskRules.js`.
 *
 * @param {Object} order
 * @param {Object} [limits]
 * @returns {{ allowed: boolean, reasons: string[], notionalUsd: number | null, exchangeSession: object|null }}
 */
export function evaluateOrderRisk(order = {}, limits = {}) {
  const context = readOrder(order, { ...DEFAULT_LIMITS, ...limits });
  const at = context.limits.now instanceof Date ? context.limits.now : new Date();
  context.exchangeSession = context.symbol ? symbolExchangeSession(context.symbol, at) : null;

  const reasons = [];
  for (const rule of ORDER_RISK_RULES) {
    const hit = rule(context);
    if (hit) reasons.push(hit);
  }
  return {
    allowed: reasons.length === 0,
    reasons,
    notionalUsd: context.notionalUsd,
    exchangeSession: context.exchangeSession,
  };
}
