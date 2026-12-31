import { formatCaseReceipt } from "../research/researchCase.js";
import { nextFreshSymbol } from "../research/researchController.js";
import { refreshPromptSessionHeader, symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { advanceBootstrapScreen, resetBootstrapState } from "./bootstrapScreen.js";
import { NON_RETRYABLE_BROKER_TOOLS } from "./loopConstants.js";

/** Forget this pass's stock screens so the next screen view may run. */
export function clearScreenDeliveries(run) {
  run.stockScreens.length = 0;
  for (const fp of [...run.pass.delivered]) {
    if (fp.startsWith("screen_")) run.pass.delivered.delete(fp);
  }
  advanceBootstrapScreen(run);
}

/** The first message of the next window: the open case, the next fresh name, or a new screen. */
async function continuationMessage(run, now) {
  const { researchStore, pass } = run;
  if (!researchStore) {
    return "The run is still open. Screen live open markets first and research the top open candidate.";
  }
  const openNow =
    typeof researchStore.getOpenCase === "function"
      ? await researchStore.getOpenCase().catch(() => null)
      : null;
  if (openNow && (!openNow.status || openNow.status === "OPEN")) {
    return `${formatCaseReceipt(openNow)}\n\nThe run is still open. Continue the open case above and call close_research_case once ready.`;
  }
  const slotExclude = [...pass.boardSymbols, ...pass.heldSymbols, ...pass.workingSymbols];
  const nextSym = await nextFreshSymbol(researchStore, {
    skip: slotExclude,
    slotExclude,
    provisional: pass.provisionalSymbols,
    fullExchanges: pass.fullExchanges,
    book: pass,
    now,
  }).catch(() => null);
  if (!nextSym) {
    return "No case is open and the prior open-market batch is finished. Call screen_stocks_heatmap to scan live open markets first.";
  }
  const sess = symbolExchangeSession(nextSym, now);
  const venue = sess.known && sess.isOpen === true ? ` (${sess.exchange} open now)` : "";
  return `No case is open. Next candidate is ${nextSym}${venue}. Call get_company_deep_dive for ${nextSym}.`;
}

/**
 * Start a fresh window inside a run-until-stop pass: keep the (clock-refreshed) first prompt,
 * drop the transcript, reset per-window counters, and keep broker failures blocked.
 */
export async function rollWindow(run, reason) {
  const now = new Date();
  const { messages, failedThisPass } = run;
  const head = messages[0];
  messages.length = 0;
  if (head) {
    if (typeof head.content === "string") {
      head.content = refreshPromptSessionHeader(head.content, now);
    }
    messages.push(head);
  }
  clearScreenDeliveries(run);
  resetBootstrapState(run);
  for (const key of [...failedThisPass.keys()]) {
    const toolName = key.split(":")[0];
    if (!NON_RETRYABLE_BROKER_TOOLS.has(toolName)) {
      failedThisPass.delete(key);
    }
  }
  run.pass.readinessSymbol = null;
  run.intentCount = 0;
  messages.push({ role: "user", content: await continuationMessage(run, now) });
  run.headLength = 1;
  run.lastAutoFingerprint = null;
  run.iterations = 0;
  run.usage.inputTokens = 0;
  run.usage.outputTokens = 0;
  run.toolCalls.length = 0;
  run.opts.onLlm?.({ phase: "continue", iteration: 0, stopReason: reason });
}
