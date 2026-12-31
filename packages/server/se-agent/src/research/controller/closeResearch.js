import { escapeRegExp } from "@buydy/iso-js";
import { symbolsInText, validateDecision } from "../../agent/decisionValidator.js";
import { budgetStatus, caseWasResearched, closeCase, deferCase } from "../case/caseLifecycle.js";
import { RESEARCH_BUDGET } from "../case/researchConstants.js";
import { closedCaseBlocksLiveMarket } from "../case/walk/sessionOrder.js";
import { suggestedSymbol } from "./screenCursor.js";
import { optionalCall, persistClose } from "./storeOps.js";

/** Defer text for a pass that ends with the case still open, first match wins. */
const FINISH_DEFER_REASONS = Object.freeze([
  ["pass_budget", "Two passes were used and the case was not closed"],
  ["time_budget", "Research time budget exhausted"],
]);
const FINISH_DEFER_FALLBACK = "Research call budget exhausted";

export function budgetReasonText(reasons, table, fallback) {
  const hit = table.find(([code]) => reasons.includes(code));
  return hit ? hit[1] : fallback;
}

/**
 * Set aside a researched case whose venue is closed once any stock market is open.
 * The screen cursor is invalidated so the next step is a live screen, not the old queue.
 */
export async function releaseClosedVenueForLiveMarket(store, now = new Date()) {
  if (!store || typeof store.getOpenCase !== "function") return null;
  const open = await store.getOpenCase();
  if (!closedCaseBlocksLiveMarket(open, now)) return null;
  const closed = deferCase(open, now, {
    reason: `${open.symbol} is closed while a stock market is open. The scan moves to the open market now.`,
    cooldownMs: 0,
  });
  const written = await persistClose(store, closed, true);
  await optionalCall(store, "setCursor", {
    screenValidAfter: now.toISOString(),
    nextSymbol: null,
  });
  await optionalCall(store, "finishCheckpoint");
  return written.closed;
}

async function evidenceSubjects(store, evidenceIds) {
  const evidence = [];
  for (const id of evidenceIds || []) {
    const row = await store.findEvidence(id);
    if (row?.symbol) {
      evidence.push({
        subjectSymbol: row.symbol,
        isComparator: row.isComparator === true,
      });
    }
  }
  return evidence;
}

/** The validator's own words after its code ("BRIEFING_CONTRADICTION: X has stored ..."). */
function validatorDetail(error) {
  const code = error?.code ? `${error.code}: ` : "";
  const message = String(error?.message || "");
  const detail = code && message.startsWith(code) ? message.slice(code.length) : message;
  return detail && detail !== error?.code ? detail : null;
}

/** Closes code may repair: they buy nothing, so a wording slip should not send the name back. */
const REPAIRABLE_OUTCOMES = new Set(["REJECTED", "DEFERRED"]);

/** Most repairs one close gets (a gap fill can follow a ticker strip, and the other way round). */
const MAX_REASON_REPAIRS = 3;

/**
 * A gap the model left out of its reason is written in by code instead of refusing the close.
 * Refusing used to send the name back for research: 15 of 68 closes on 2026-12-10, and 108
 * DEFERRED closes refused on BRIEFING_GAP over 2026-12-14..17. A BUY still owes every phrase.
 */
function withGapsFilled(reason, error) {
  const gaps = Array.isArray(error.gaps) ? error.gaps : [];
  if (!gaps.length) return null;
  return `${String(reason || "").trim()} Gaps: ${gaps.join("; ")}.`.trim();
}

/**
 * Other tickers the model carried in from earlier in the pass are taken out of a REJECTED or
 * DEFERRED reason instead of refusing it (43 such refusals over 2026-12-14..17). Only when the
 * reason also names the open case: a reason about another ticker alone is still refused, as its
 * evidence may be that ticker's. A BUY that names another ticker is still refused.
 */
function withForeignSymbolsRemoved(reason, error, caseSymbol) {
  const foreign = Array.isArray(error.foreign) ? error.foreign.filter(Boolean) : [];
  if (!foreign.length || !caseSymbol) return null;
  if (!symbolsInText(reason).includes(String(caseSymbol).toUpperCase())) return null;
  let text = String(reason || "");
  for (const symbol of foreign) {
    text = text.replace(
      new RegExp(`(?<![A-Z0-9-])${escapeRegExp(symbol)}\\b`, "gi"),
      "another name"
    );
  }
  return text === reason ? null : text;
}

/** The repaired reason for a refused close, or null when code may not repair it. */
function repairedReason(outcome, reason, error, caseSymbol) {
  if (!REPAIRABLE_OUTCOMES.has(outcome)) return null;
  if (error?.code === "BRIEFING_GAP") return withGapsFilled(reason, error);
  if (error?.code === "DECISION_SYMBOL_MISMATCH") {
    return withForeignSymbolsRemoved(reason, error, caseSymbol);
  }
  return null;
}

function rejectedClose(open, error) {
  const gaps = Array.isArray(error.gaps) ? error.gaps : [];
  return {
    error: error.code || "DECISION_SYMBOL_MISMATCH",
    symbol: open.symbol,
    foreign: error.foreign || [],
    gaps,
    summary: gaps.length
      ? `Repeat these gaps and say whether the rank still holds: ${gaps.join("; ")}.`
      : validatorDetail(error),
  };
}

/** Reason prefix of the deferral the loop writes when a close is rejected twice on its briefing. */
export const CODE_BRIEFING_DEFERRAL_REASON =
  "Deferred by code: the close was rejected again for the same briefing (briefing_gap_unresolved).";

function isCodeBriefingDeferral(outcome, reason) {
  return outcome === "DEFERRED" && String(reason || "") === CODE_BRIEFING_DEFERRAL_REASON;
}

export async function closeOpenResearchCase(
  store,
  {
    outcome,
    reason,
    nextQuestion,
    need = null,
    now = new Date(),
    marketOpen = null,
    allowedSymbols = [],
  }
) {
  const open = await store.getOpenCase();
  if (!open) return null;
  const evidence = await evidenceSubjects(store, open.evidenceIds);
  const check = (text) =>
    validateDecision({ symbol: open.symbol, reason: text, allowedSymbols }, open, evidence, {
      // A code deferral concludes nothing: only the symbol rules apply, not the briefing ones.
      briefing: !isCodeBriefingDeferral(outcome, text),
    });
  let closeReason = reason;
  for (let repairs = 0; ; repairs += 1) {
    try {
      check(closeReason);
      break;
    } catch (error) {
      const repaired =
        repairs < MAX_REASON_REPAIRS
          ? repairedReason(outcome, closeReason, error, open.symbol)
          : null;
      if (!repaired) return rejectedClose(open, error);
      closeReason = repaired;
    }
  }
  const closed = closeCase(open, outcome, now, {
    reason: closeReason,
    nextQuestion,
    need,
  });
  const written = await persistClose(store, closed, marketOpen);
  return written.closed;
}

function finishDeferReason(budget, stepLimit) {
  if (stepLimit && !budget.exhausted) return "Step limit reached before the case was closed";
  return budgetReasonText(budget.reasons, FINISH_DEFER_REASONS, FINISH_DEFER_FALLBACK);
}

export async function finishResearchPass(
  store,
  { now = new Date(), marketOpen = null, stepLimit = false, reason = null } = {}
) {
  const open = await store.getOpenCase();
  if (!open || open.status !== "OPEN") return null;
  if (!caseWasResearched(open)) {
    if (!stepLimit) return null;
    const closed = deferCase(open, now, {
      reason: "Opened from the screen and never researched",
      cooldownMs: RESEARCH_BUDGET.screenFreshMs,
    });
    const written = await persistClose(store, closed, marketOpen);
    return written.closed;
  }
  const budget = budgetStatus(open, now);
  if (!budget.exhausted && !stepLimit) return null;
  const closed = deferCase(open, now, {
    reason: reason || finishDeferReason(budget, stepLimit),
  });
  const written = await persistClose(store, closed, marketOpen);
  return written.closed;
}

export async function recordEndedPass(
  store,
  { fingerprint: endedFingerprint, excludeSymbol, now = new Date() }
) {
  const next = await suggestedSymbol(store, now, excludeSymbol || null);
  await optionalCall(store, "setCursor", {
    endedFingerprint: endedFingerprint || null,
    nextSymbol: next,
  });
  await optionalCall(store, "finishCheckpoint");
  return next;
}
