import { insertJournalEntry, isPolicyCriticCycle, reviewPolicyProposal } from "@buydy/se-agent";
import { outcomePayload, verifiedOutcomeRow } from "./closedOutcomes.js";

function extractIbkrOrderId(result) {
  return result?.resultSummary?.ibkrOrderId || result?.orderId || result?._id || null;
}

/** One `recommendation` row per successful preview. */
export async function journalRecommendations(recommendations, journalOpts) {
  for (const rec of recommendations) {
    await insertJournalEntry(
      { kind: "recommendation", buydySymbol: rec.buydySymbol, payload: rec.payload },
      journalOpts
    );
  }
}

/**
 * One `order` row per successful place, paired by index with the same place calls
 * so the broker order id lands on its own row.
 */
export async function journalOrders(orders, toolCalls, journalOpts) {
  const placeCalls = toolCalls.filter((c) => c.name === "place_limit_order" && c.ok !== false);
  for (let i = 0; i < orders.length; i += 1) {
    const ord = orders[i];
    await insertJournalEntry(
      {
        kind: "order",
        buydySymbol: ord.buydySymbol,
        ibkrOrderId: extractIbkrOrderId(placeCalls[i]) || null,
        payload: ord.payload,
      },
      journalOpts
    );
  }
}

export async function journalDecisions(decisions, journalOpts) {
  for (const decision of decisions) {
    await insertJournalEntry(
      { kind: "decision", buydySymbol: decision.buydySymbol, payload: decision.payload },
      journalOpts
    );
  }
}

/**
 * One `outcome` row per close. Returns the rows the policy learner reads.
 *
 * @param {Array<object>} closed
 * @param {Map<string, object|null>} lastDecisionBySymbol
 * @param {Array<object>} opportunities stored slate, for attribution
 * @param {object} journalOpts
 */
export async function journalOutcomes(closed, lastDecisionBySymbol, opportunities, journalOpts) {
  const verifiedOutcomes = [];
  for (const outcome of closed) {
    const linked = lastDecisionBySymbol.get(outcome.buydySymbol) || null;
    const payload = outcomePayload(outcome, linked, opportunities);
    await insertJournalEntry(
      { kind: "outcome", buydySymbol: outcome.buydySymbol, payload },
      journalOpts
    );
    verifiedOutcomes.push(verifiedOutcomeRow(outcome.buydySymbol, payload));
  }
  return verifiedOutcomes;
}

/** On a critic cycle, one `policy_proposal` row per distinct skip-rule reason code. */
export async function journalPolicyProposals(cycleCount, policy, journalOpts) {
  if (!isPolicyCriticCycle(cycleCount)) return;
  const seen = new Set();
  for (const rule of policy.rules || []) {
    const reasonCode = rule.if?.reasonCode;
    if (!reasonCode || seen.has(reasonCode)) continue;
    seen.add(reasonCode);
    const verdict = reviewPolicyProposal({ reasonCode, then: "skip" }, policy);
    await insertJournalEntry(
      {
        kind: "policy_proposal",
        payload: { reasonCode, then: "skip", accepted: verdict.accepted, reason: verdict.reason },
      },
      journalOpts
    );
  }
}
