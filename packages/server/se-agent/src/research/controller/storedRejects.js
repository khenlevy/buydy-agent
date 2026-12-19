import { closeCase, decisionFromCase } from "../case/caseLifecycle.js";
import { symbolIsOpen } from "../case/symbols.js";
import { bestEffortHook, isClosedForResearch, optionalCall } from "./storeOps.js";

/** Stored rejects on an open venue, one per symbol. */
function openMarketRejects(rejects, now) {
  const out = [];
  const seen = new Set();
  for (const row of rejects) {
    const symbol = String(row?.symbol || "").toUpperCase();
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    if (!symbolIsOpen(symbol, now)) continue;
    out.push({ symbol, reason: row.reason });
  }
  return out;
}

async function writeRejects(store, closedCases, decisions) {
  if (typeof store.bulkRecordStoredRejects === "function") {
    await store.bulkRecordStoredRejects(closedCases, decisions);
    return;
  }
  for (let i = 0; i < closedCases.length; i += 1) {
    const closed = closedCases[i];
    if (typeof store.recordStoredReject === "function") await store.recordStoredReject(closed);
    else if (typeof store.closeCase === "function") await store.closeCase(closed);
    if (typeof store.appendDecision === "function") {
      await store.appendDecision(decisions[i]);
    }
  }
}

/**
 * A screen's stored buy-bar failures on open venues close as REJECTED right away.
 * The board hook sees every one; only names not already closed are written.
 */
export async function closeStoredOpenMarketRejects(store, rejects, now, onCaseClosed = null) {
  if (!Array.isArray(rejects) || !rejects.length) return;
  const openRejects = openMarketRejects(rejects, now);
  if (!openRejects.length) return;

  const blocked = await optionalCall(store, "cooldownMap", now);
  const freshClosed = [];
  const freshDecisions = [];
  for (const row of openRejects) {
    const closed = closeCase({ symbol: row.symbol, findings: {} }, "REJECTED", now, {
      reason: row.reason || `${row.symbol} is already out on a stored metric.`,
      nextQuestion: "",
    });
    await bestEffortHook(onCaseClosed, closed);
    if (await isClosedForResearch(store, blocked, row.symbol, now)) continue;
    freshClosed.push(closed);
    freshDecisions.push(decisionFromCase(closed, true));
  }
  if (freshClosed.length) await writeRejects(store, freshClosed, freshDecisions);
}
