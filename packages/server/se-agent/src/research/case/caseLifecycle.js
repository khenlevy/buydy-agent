import { caseHasStalePriceLinked, STALE_DIVE_RETRY_MS } from "../readingFreshness.js";
import { researchStep } from "../researchStep.js";
import { RESEARCH_BUDGET, RESEARCH_OUTCOMES } from "./researchConstants.js";
import { upperSymbol } from "./symbols.js";
import { isScreenTool } from "./toolKinds.js";

const MAX_FILING_HEADLINES = 3;
const MAX_FILING_FLAGS = 5;
const MAX_FILING_SUMMARY = 240;

export function isBlockingClose(status) {
  return status === "DEFERRED" || status === "REJECTED" || status === "ERROR";
}

export function caseWasResearched(caseDoc) {
  return (caseDoc?.callsUsed || 0) > 0 || Object.keys(caseDoc?.findings || {}).length > 0;
}

export function screenIsFresh(evidence, now = new Date(), validAfter = null) {
  if (!evidence?.fetchedAt) return false;
  const fetched = new Date(evidence.fetchedAt).getTime();
  if (validAfter) {
    const floor = new Date(validAfter).getTime();
    if (Number.isFinite(floor) && fetched < floor) return false;
  }
  return now.getTime() - fetched < RESEARCH_BUDGET.screenFreshMs;
}

const AGED_READS = new Set(["deep_dive", "filing_review"]);

/**
 * A deep dive or filing read saved more than six hours ago. These had no age limit, so a stock
 * seen again after its cooldown was judged on its old readings and a new filing was never seen:
 * 10 of 11 stocks served from a saved dive were deferred on 2026-12-31, 0 of 59 read fresh.
 */
function isAgedRead(existing, now) {
  if (!AGED_READS.has(existing.operation)) return false;
  const fetched = Date.parse(existing.fetchedAt);
  return !Number.isFinite(fetched) || now.getTime() - fetched >= RESEARCH_BUDGET.readingReuseMs;
}

/** Saved evidence is served again unless it is an old screen or read, a stale deep dive, or a first transient failure. */
export function shouldReuseEvidence(existing, now = new Date(), validAfter = null) {
  if (!existing) return false;
  if (existing.operation === "screen" || isScreenTool(existing.tool)) {
    return screenIsFresh(existing, now, validAfter);
  }
  if (isAgedRead(existing, now)) return false;
  if (
    existing.operation === "deep_dive" &&
    caseHasStalePriceLinked({ findings: existing.findings }, now)
  ) {
    const fetched = existing.fetchedAt ? Date.parse(existing.fetchedAt) : NaN;
    if (!Number.isFinite(fetched) || now.getTime() - fetched >= STALE_DIVE_RETRY_MS) {
      return false;
    }
  }
  if (existing.state === "FAILED_TRANSIENT" && (existing.attempts || 1) < 2) return false;
  return true;
}

function filingNumbersFinding(evidence) {
  return {
    status: evidence.state,
    reason: evidence.reason || null,
    retryAllowed: evidence.retryAllowed === true,
    latestPublishedAt: evidence.latestPublishedAt || null,
    headlines: Array.isArray(evidence.headlines)
      ? evidence.headlines.slice(0, MAX_FILING_HEADLINES)
      : [],
    riskFlags: Array.isArray(evidence.riskFlags)
      ? evidence.riskFlags.slice(0, MAX_FILING_FLAGS)
      : [],
    summary: evidence.summary ? String(evidence.summary).slice(0, MAX_FILING_SUMMARY) : null,
  };
}

export function mergeFindings(caseDoc, evidence) {
  const findings = { ...(caseDoc?.findings || {}) };
  if (evidence?.findings) Object.assign(findings, evidence.findings);
  if (evidence?.operation === "filing_review") {
    findings.filingNumbers = filingNumbersFinding(evidence);
  }
  if (evidence?.operation === "peer_comparison") {
    findings.peerComparison = { status: "OBSERVED" };
  }
  const ops = new Set(caseDoc?.completedOperations || []);
  if (evidence?.operation && evidence.operation !== "screen") ops.add(evidence.operation);
  return { findings, completedOperations: [...ops] };
}

export function budgetStatus(caseDoc, now = new Date(), options = {}) {
  const started = new Date(caseDoc?.startedAt || now).getTime();
  const reasons = [];
  const elapsed = now.getTime() - started;
  if ((caseDoc?.callsUsed || 0) >= RESEARCH_BUDGET.maxBuydyCalls) reasons.push("call_budget");
  if ((caseDoc?.passCount || 0) >= RESEARCH_BUDGET.maxPasses) reasons.push("pass_budget");
  if (elapsed >= RESEARCH_BUDGET.maxAgeMs) reasons.push("time_budget");
  if (options.sessionOpen === true && elapsed >= RESEARCH_BUDGET.openScanMs) {
    reasons.push("open_scan_budget");
  }
  return { exhausted: reasons.length > 0, reasons };
}

export function priorDeferredContext(doc) {
  if (!doc || doc.status !== "DEFERRED") return null;
  return {
    priorStatus: "DEFERRED",
    closedAt: doc.closedAt || null,
    reason: doc.reason || null,
    remainingQuestions: Array.isArray(doc.remainingQuestions)
      ? doc.remainingQuestions.slice(0, 2)
      : [],
    need: doc.need || null,
  };
}

export function emptyOpenCase(userId, symbol, now = new Date(), priorDeferred = null) {
  return {
    userId,
    symbol: upperSymbol(symbol),
    status: "OPEN",
    findings: {},
    completedOperations: [],
    callsUsed: 0,
    passCount: 0,
    evidenceIds: [],
    startedAt: now.toISOString(),
    closedAt: null,
    nextEligibleAt: null,
    reason: null,
    remainingQuestions: [],
    priorContext: priorDeferredContext(priorDeferred),
  };
}

function bestQuestion(caseDoc) {
  const filing = caseDoc?.findings?.filingNumbers;
  const dcf = caseDoc?.findings?.dcf;
  if (dcf?.status === "NOT_APPLICABLE" || dcf?.status === "NOT_AVAILABLE") {
    return "Can another stored valuation reading establish a margin of safety?";
  }
  if (filing?.status === "UNREADABLE") {
    return "Did a newer filing arrive with readable figures?";
  }
  return caseDoc?.remainingQuestions?.[0] || "What stored sign is still missing?";
}

function closeCooldownMs(outcome, extra) {
  if (extra.cooldownMs != null) return extra.cooldownMs;
  return outcome === "QUALIFIED" ? 0 : RESEARCH_BUDGET.cooldownMs;
}

export function closeCase(caseDoc, outcome, now = new Date(), extra = {}) {
  if (!RESEARCH_OUTCOMES.includes(outcome)) {
    throw new Error(`Invalid research outcome: ${outcome}`);
  }
  const question = extra.nextQuestion || bestQuestion(caseDoc);
  const cooldown = closeCooldownMs(outcome, extra);
  return {
    ...caseDoc,
    status: outcome,
    closedAt: now.toISOString(),
    reason: extra.reason || caseDoc?.reason || outcome,
    remainingQuestions: question ? [question] : [],
    nextEligibleAt: cooldown > 0 ? new Date(now.getTime() + cooldown).toISOString() : null,
    signs: extra.signs || caseDoc?.signs || null,
    need: outcome === "QUALIFIED" ? null : extra.need || null,
  };
}

export function deferCase(caseDoc, now = new Date(), extra = {}) {
  return closeCase(caseDoc, "DEFERRED", now, {
    reason: extra.reason || "Research budget exhausted",
    nextQuestion: extra.nextQuestion,
    cooldownMs: extra.cooldownMs,
  });
}

export function nextResearchAction(caseDoc, now = new Date()) {
  return researchStep(caseDoc, now).text;
}

export function isCloseStepAction(caseDoc, now = new Date()) {
  return researchStep(caseDoc, now).step === "close";
}

export function decisionFromCase(caseDoc, marketOpen) {
  const outcome = caseDoc.status;
  return {
    symbol: caseDoc.symbol,
    decision: outcome === "QUALIFIED" ? "WATCH" : "NO_TRADE",
    researchOutcome: outcome,
    reason: caseDoc.reason || outcome,
    evidenceIds: Array.isArray(caseDoc.evidenceIds) ? [...caseDoc.evidenceIds] : [],
    marketOpen: marketOpen ?? null,
    portfolioChecked: false,
    createdAt: caseDoc.closedAt || new Date().toISOString(),
  };
}
