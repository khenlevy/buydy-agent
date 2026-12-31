import { formatCaseReceipt } from "../case/caseReceipt.js";
import {
  budgetStatus,
  caseWasResearched,
  mergeFindings,
  nextResearchAction,
  shouldReuseEvidence,
} from "../case/caseLifecycle.js";
import { evidenceFromToolResult } from "../case/evidence/toolEvidence.js";
import { receiptBody } from "../case/receiptBody.js";
import { RESEARCH_BUDGET } from "../case/researchConstants.js";
import { symbolIsOpen } from "../case/symbols.js";
import {
  fingerprint,
  isComparisonScreen,
  isScreenTool,
  isTickerResearchTool,
  symbolFromInput,
} from "../case/toolKinds.js";
import { screenExcludeSet } from "./screenCursor.js";
import { closeStoredOpenMarketRejects } from "./storedRejects.js";
import { bestEffortHook, emptyRelease, optionalCall, persistClose } from "./storeOps.js";

function opensCase(name, symbol) {
  return Boolean(symbol) && (isTickerResearchTool(name) || name === "screen_etf_heatmap");
}

/** A completed read of the filings after the snapshot clears the news gate. A failed one does not. */
function withPostSnapshotFiling(merged, name, input, error) {
  if (error || name !== "get_company_disclosures" || !input?.publishedAfter) return merged;
  return {
    ...merged,
    findings: {
      ...(merged?.findings || {}),
      postSnapshotFiling: {
        read: true,
        publishedAfter: String(input.publishedAfter),
      },
    },
  };
}

function blockedReply(content) {
  return {
    executed: false,
    blocked: true,
    content: { blocked: true, ...content },
  };
}

/** A symbol whose case is closed is not researched again until its cooldown ends. */
async function closedSymbolBlock(store, symbol, now) {
  if (!symbol || typeof store.closedSymbol !== "function") return null;
  const closed = await store.closedSymbol(symbol, now);
  if (!closed) return null;
  const cursor = await optionalCall(store, "getCursor");
  return {
    executed: false,
    blocked: true,
    cached: false,
    content: {
      blocked: true,
      state: closed.status,
      symbol,
      summary: `${symbol} is ${closed.status}. Research ${cursor?.nextSymbol || "the next name"}.`,
      ...(cursor?.nextSymbol ? { next: cursor.nextSymbol } : {}),
    },
  };
}

/** Claim the symbol. A name in cooldown answers with its closed state instead. */
async function claimCase(store, symbol, now) {
  const claimed = await store.claimSymbol(symbol, now);
  if (!claimed.ok && claimed.reason === "cooldown") {
    return {
      reply: {
        executed: false,
        cached: true,
        content: {
          cached: true,
          symbol,
          state: claimed.case?.status || "DEFERRED",
          summary: claimed.case?.reason || "Case is closed until nextEligibleAt",
        },
      },
    };
  }
  return { case: claimed.case || null };
}

/** Receipt content plus the screen's metric coverage, for a saved or fresh evidence row. */
async function evidenceReceipt(store, pass, now, evidence, cached, nextAction) {
  const isScreen = evidence.operation === "screen" || isScreenTool(evidence.tool);
  const exclude = isScreen && pass?.untilStop ? await screenExcludeSet(store, pass, now) : null;
  return {
    content: receiptBody(evidence, cached, now, {
      exclude,
      nextAction,
      omitFindings: Boolean(pass?.untilStop && evidence.operation === "deep_dive"),
    }),
    metricGaps: evidence.metricGaps || [],
    metricPresent: evidence.metricPresent || [],
  };
}

/** Saved evidence is replayed onto the open case without calling the tool again. */
async function serveSavedEvidence(store, { name, symbol, fp, existing, open, now, pass }) {
  let current = open;
  let nextAction = null;
  if (opensCase(name, symbol)) {
    if (!current) {
      const claim = await claimCase(store, symbol, now);
      if (claim.reply) return claim.reply;
      current = claim.case || current;
    }
    if (current && symbol === current.symbol) {
      const evIds = new Set(current.evidenceIds || []);
      evIds.add(existing.fingerprint || fp);
      current = await store.saveCase({
        ...current,
        ...mergeFindings(current, existing),
        callsUsed: Math.max(1, current.callsUsed || 0),
        evidenceIds: [...evIds],
      });
      nextAction = nextResearchAction(current, now);
      await bestEffortHook(pass?.onCaseObserved, current);
    }
  }
  const evidence = { ...existing, fingerprint: existing.fingerprint || fp };
  return {
    executed: false,
    cached: true,
    ...(await evidenceReceipt(store, pass, now, evidence, true, nextAction)),
  };
}

/**
 * The open case's call budget is spent. A one-shot pass also stops on its time budget;
 * a continuous run stops only a runaway case whose core reads are done.
 */
function researchBudgetBlock(open, name, symbol, now, pass) {
  if (!open || !opensCase(name, symbol) || symbol !== open.symbol) return null;
  const spent = budgetStatus(open, now, {
    sessionOpen: symbolIsOpen(open.symbol, now),
  });
  const calls = open.callsUsed || 0;
  const ops = new Set(open.completedOperations || []);
  const coreDone = (ops.has("deep_dive") || ops.has("etf_briefing")) && ops.has("filing_review");
  const continuousRunaway =
    Boolean(pass?.untilStop) && coreDone && calls >= RESEARCH_BUDGET.maxBuydyCalls;
  const oneShotSpent =
    !pass?.untilStop && (calls >= RESEARCH_BUDGET.maxBuydyCalls || spent.exhausted);
  if (!oneShotSpent && !continuousRunaway) return null;
  return blockedReply({
    reason: "research_budget",
    summary: spent.reasons.includes("open_scan_budget")
      ? `Open-market time for ${open.symbol} is used. Close it and research the next open name.`
      : formatCaseReceipt(open, now),
  });
}

async function runTool(execute) {
  try {
    return { result: await execute(), error: null };
  } catch (err) {
    return { result: null, error: err?.message || String(err) };
  }
}

/**
 * Fold a fresh result into the open case it is about. A transient failure is not
 * recorded, so the same call can run again. Returns the case's next action.
 */
async function recordOnOpenCase(store, { name, symbol, input, fp, classified, error, now, pass }) {
  const open = await store.getOpenCase();
  if (!open || !opensCase(name, symbol) || symbol !== open.symbol) return null;
  if (error && classified.state === "FAILED_TRANSIENT") return null;
  const updatedCase = await store.saveCase({
    ...open,
    ...withPostSnapshotFiling(mergeFindings(open, classified), name, input, error),
    callsUsed: (open.callsUsed || 0) + 1,
    evidenceIds: [...(open.evidenceIds || []), fp],
  });
  const nextAction = nextResearchAction(updatedCase, now);
  if (!error) await bestEffortHook(pass?.onCaseObserved, updatedCase);
  return nextAction;
}

/** A different unresearched case is released; a researched one blocks the new symbol. */
async function settleOtherOpenCase(store, open, name, symbol, now) {
  if (!open || !symbol || !opensCase(name, symbol) || symbol === open.symbol) return { open };
  if (caseWasResearched(open)) {
    return {
      reply: blockedReply({
        reason: "other_case_open",
        state: "OPEN",
        summary: `Close ${open.symbol} with close_research_case before researching ${symbol}.`,
      }),
    };
  }
  await persistClose(store, emptyRelease(open, now), null);
  return { open: null };
}

/** Save the classified result. A screen also closes its stored open-market rejects. */
async function saveFreshEvidence(store, { name, input, fp, symbol, existing, now, pass }, run) {
  const classified = evidenceFromToolResult(name, run.result, run.error);
  const saved = await store.saveEvidence(fp, {
    ...classified,
    tool: name,
    fingerprint: fp,
    symbol: symbol || null,
    fetchedAt: now.toISOString(),
    attempts: (existing?.attempts || 0) + 1,
    operation:
      name === "screen_stocks_heatmap" && isComparisonScreen(input)
        ? "comparison_screen"
        : classified.operation,
  });
  if (classified.operation === "screen" && !run.error) {
    try {
      await closeStoredOpenMarketRejects(store, classified.storeRejects, now, pass?.onCaseClosed);
    } catch {
      /* a stored reject is best-effort; the walk list still skips it */
    }
  }
  return { classified, saved };
}

export async function gateResearchTool(
  store,
  { name, input, execute, now = new Date(), pass = null }
) {
  const fp = fingerprint(name, input);
  const symbol = symbolFromInput(input);
  const closedBlock = await closedSymbolBlock(store, symbol, now);
  if (closedBlock) return closedBlock;

  const settled = await settleOtherOpenCase(store, await store.getOpenCase(), name, symbol, now);
  if (settled.reply) return settled.reply;
  let { open } = settled;

  const existing = await store.findEvidence(fp);
  const screenCursor = await optionalCall(store, "getCursor");
  if (shouldReuseEvidence(existing, now, screenCursor?.screenValidAfter)) {
    return serveSavedEvidence(store, {
      name,
      symbol,
      fp,
      existing,
      open,
      now,
      pass,
    });
  }
  if (!open && opensCase(name, symbol)) {
    const claim = await claimCase(store, symbol, now);
    if (claim.reply) return claim.reply;
    open = claim.case || open;
  }
  const budgetBlock = researchBudgetBlock(open, name, symbol, now, pass);
  if (budgetBlock) return budgetBlock;

  const run = await runTool(execute);
  const call = { name, input, fp, symbol, existing, now, pass };
  const { classified, saved } = await saveFreshEvidence(store, call, run);
  const nextAction = await recordOnOpenCase(store, {
    ...call,
    classified,
    error: run.error,
  });
  return {
    executed: true,
    cached: false,
    ...(await evidenceReceipt(store, pass, now, saved, false, nextAction)),
    ...(classified.symbolsBySector ? { symbolsBySector: classified.symbolsBySector } : {}),
    error: run.error,
  };
}
