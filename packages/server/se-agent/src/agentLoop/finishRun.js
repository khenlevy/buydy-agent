import { finishResearchPass, recordEndedPass } from "../research/researchController.js";
import { formatCloseLine } from "../research/researchCase.js";
import { reportRepeatedEvidence } from "../agent/passReporter.js";
import { STOPPED_TEXT } from "./loopConstants.js";

/** Repeated evidence ends the pass: close that case and move the cursor to the next name. */
async function closeRepeatedEvidence(run) {
  const { researchStore, repeatedEvidence, marketOpen } = run;
  let researchClose = null;
  const open = await researchStore.getOpenCase();
  const symbol = repeatedEvidence.details?.symbol;
  if (open && symbol && open.symbol === symbol) {
    researchClose = await finishResearchPass(researchStore, {
      marketOpen,
      stepLimit: true,
      reason: "Same saved evidence was requested again",
    });
  }
  const nextSymbol = await recordEndedPass(researchStore, {
    fingerprint: repeatedEvidence.details?.fingerprint,
    excludeSymbol: researchClose?.symbol || repeatedEvidence.details?.symbol,
  });
  if (repeatedEvidence.details) repeatedEvidence.details.nextSymbol = nextSymbol;
  if (researchClose && nextSymbol) researchClose.nextSymbol = nextSymbol;
  run.finalText = reportRepeatedEvidence(repeatedEvidence, researchClose);
  run.stopReason = "repeated_evidence";
  return researchClose;
}

/** A bounded pass with a store settles its case (defer on the step limit) and its checkpoint. */
async function settleBoundedPass(run, hitStepLimit) {
  const { researchStore, marketOpen, researchSession } = run;
  let researchClose = await finishResearchPass(researchStore, {
    marketOpen,
    stepLimit: hitStepLimit,
  });
  if (typeof researchStore.finishCheckpoint === "function") await researchStore.finishCheckpoint();
  if (researchClose && /never researched/.test(researchClose.reason || "")) {
    const next = await recordEndedPass(researchStore, {
      fingerprint: null,
      excludeSymbol: researchClose.symbol,
    });
    researchClose.nextSymbol = next;
  }
  if (!researchClose && researchSession.lastResearchClose) {
    researchClose = researchSession.lastResearchClose;
  }
  if (researchClose && (!run.finalText || hitStepLimit)) {
    run.finalText = formatCloseLine(researchClose);
    run.stopReason = "research_deferred";
  }
  return researchClose;
}

function stepLimitText(toolCalls) {
  const failures = toolCalls.filter((call) => call.ok === false).slice(-3);
  const detail = failures.map((call) => `${call.name}: ${call.error || "failed"}`).join("; ");
  return detail
    ? `Step limit reached. No case was open. Last failures: ${detail}.`
    : "Step limit reached before a case was opened.";
}

async function settleResearchClose(run, hitStepLimit) {
  if (run.repeatedEvidence && run.researchStore) return closeRepeatedEvidence(run);
  if (run.aborted()) {
    run.finalText = STOPPED_TEXT;
    run.stopReason = "agent_stopped";
    return run.researchSession.lastResearchClose || null;
  }
  if (run.researchStore && !run.untilStop) return settleBoundedPass(run, hitStepLimit);
  return null;
}

/** Settle the case after the loop and build the run result. */
export async function finishRun(run) {
  const { quotas, researchStore, researchSession } = run;
  const hitStepLimit =
    !run.finalText &&
    !run.repeatedEvidence &&
    !run.dataPathDown &&
    run.iterations >= quotas.maxIterations;
  let researchClose = await settleResearchClose(run, hitStepLimit);

  if (!run.finalText && hitStepLimit) {
    run.finalText = stepLimitText(run.toolCalls);
    run.stopReason = "max_iterations";
  }
  if (!researchClose && researchSession.lastResearchClose) {
    researchClose = researchSession.lastResearchClose;
  }

  const stillOpen = researchStore ? await researchStore.getOpenCase() : null;
  const openCase = stillOpen?.status === "OPEN" ? stillOpen : null;

  return {
    answer: run.finalText,
    stopReason: run.stopReason,
    queueExhausted: run.queueExhausted === true,
    researchClose,
    openCase,
    passEnd: run.repeatedEvidence
      ? { reason: "REPEATED_EVIDENCE", ...(run.repeatedEvidence.details || {}) }
      : null,
    iterations: run.iterations,
    toolCalls: run.toolCalls,
    usage: run.usage,
    quotas: { ...quotas },
    model: run.model,
    provider: run.provider,
    userId: run.context.userId,
    barRefusals: run.barRefusals,
    catalogNeedConsumed: run.catalogNeedConsumed,
  };
}
