import { evaluateEntryDecision, mergeEntryIntoRisk } from "../evaluateEntryDecision.js";
import { evaluateOrderRisk } from "../../execution/riskGate.js";
import { liveRiskLimits } from "./executionContext.js";

/** The order risk gate plus the entry decision gates. */
export async function gateBuy(input, { order, book, decisionInputs, closeGuard, now }) {
  const { budget, portfolio } = book;
  const risk = evaluateOrderRisk(
    order,
    liveRiskLimits({
      riskLimits: input.riskLimits,
      budget,
      positions: portfolio.positions,
      openOrders: portfolio.openOrders,
      now,
      equityUsd: budget.equityUsd,
    })
  );
  const entry = await evaluateEntryDecision({
    order,
    topUp: book.topUpUsd != null,
    broker: input.broker,
    provider: input.provider,
    decisionInputs,
    minutesRemaining: closeGuard.minutesRemaining,
    closeGuardMinutes: input.closeGuardMinutes,
    limits: { ...(input.riskLimits || {}), accountEquityUsd: budget.equityUsd },
    thesis: input.thesis,
    policy: input.policy,
    avoidSymbols: input.avoidSymbols,
    now,
  });
  return { risk: mergeEntryIntoRisk(risk, entry), entry };
}
