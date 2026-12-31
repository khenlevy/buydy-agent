// Steps code can take without asking the model: the research tool it already picked, or a reject
// the stored buy bar already decided. Only the close judgment goes to the model.
import { buyCaseGate } from "../decisions/buyCaseGate.js";
import { inspectBuyQualityBar } from "../decisions/buyQualityBar.js";
import { caseGapPhrases, fingerprint } from "../research/researchCase.js";
import { claimGateTool, codeChosenTool, gateToolDue } from "./traderTurn.js";

/**
 * On by default. `AGENT_LEAN_LOOP=false` restores the old loop: a model call for every step,
 * and the transcript kept across cases.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function leanLoopEnabled(env = {}) {
  return (
    String(env?.AGENT_LEAN_LOOP ?? "")
      .trim()
      .toLowerCase() !== "false"
  );
}

/**
 * REJECTED close for an open stock or fund case whose stored readings already fail the buy bar.
 * A buy is impossible there (the close gate refuses CLOSE_QUALIFIED), so the model call only
 * chose between reject and defer. Missing readings are not a stored failure: those still go
 * to the model. Not during a readiness pass, and not before the deep dive has run.
 *
 * @returns {{ tool: string, input: object, reason: string }|null}
 */
export function storedBarReject(run, machine) {
  if (!machine?.symbol || !machine.step || machine.step === "deep_dive") return null;
  if (run.pass?.readinessSymbol) return null;
  const gate = buyCaseGate(machine.symbol, machine.findings || {});
  if (!gate.refuse || gate.withheld || !gate.row) return null;
  const check = inspectBuyQualityBar(gate.row);
  if (check.clears || check.failsStored !== true) return null;
  const blockers = (check.blockers || []).join("; ");
  return {
    tool: "close_research_case",
    input: {
      outcome: "REJECTED",
      reason: `${machine.symbol} fails the buy bar on stored readings: ${blockers}.`,
      symbol: machine.symbol,
    },
    reason: "stored_bar_fail",
  };
}

/** The filings were asked for and nothing came back: no numbers, no headline, no flag to judge. */
function filingsHoldNothing(filing) {
  if (filing?.status !== "UNREADABLE") return false;
  return !filing.headlines?.length && !filing.riskFlags?.length && !filing.latestPublishedAt;
}

/**
 * QUALIFIED close for a stock whose stored readings all clear the buy bar and whose filings
 * returned nothing to read. An unreadable filing is not a trap (trader rule 13), but the model
 * deferred on it anyway: at least 771 closes over 2026-12-18..31, one qualified close since
 * 2026-12-13, so no seat could be bought. Any filing with a number, a headline, a flag or a date
 * still goes to the model. A qualified seat is only a candidate: the fresh buy bar, entry checks,
 * filing window, sizing and risk gate all run again before an order.
 *
 * @returns {{ tool: string, input: object, reason: string }|null}
 */
export function storedBarQualify(run, machine) {
  if (!machine?.symbol || machine.step !== "close" || run.pass?.readinessSymbol) return null;
  const findings = machine.findings || {};
  if (findings.etf || !filingsHoldNothing(findings.filingNumbers)) return null;
  const gate = buyCaseGate(machine.symbol, findings);
  if (gate.refuse) return null;
  const gaps = caseGapPhrases(findings);
  const upside = Math.round(gate.row.upsidePct * 100);
  return {
    tool: "close_research_case",
    input: {
      outcome: "QUALIFIED",
      reason:
        `${machine.symbol} clears the buy bar on stored readings: DCF HIGH with ${upside}% upside, cash quality HIGH. ` +
        `Its filings returned nothing to read, which sizes the buy smaller.` +
        (gaps.length ? ` Gaps: ${gaps.join("; ")}.` : ""),
      symbol: machine.symbol,
    },
    reason: "stored_bar_clear",
  };
}

/**
 * DEFERRED close for a stock whose deep dive came back without a reading the buy bar needs. The
 * close gate refuses to qualify it, so filings and a model call cannot change the outcome: 92 of
 * 158 deep dives on 2026-12-31. Funds, readiness passes and a price-shock check stay with the model.
 *
 * @returns {{ tool: string, input: object, reason: string }|null}
 */
export function storedBarMissing(run, machine) {
  if (!machine?.symbol || !machine.step || machine.step === "deep_dive") return null;
  const findings = machine.findings || {};
  if (run.pass?.readinessSymbol || findings.etf || !findings.dcf) return null;
  const gate = buyCaseGate(machine.symbol, findings);
  if (!gate.refuse || gate.newsShock) return null;
  let missing = "its stored price or cash readings are too old";
  if (!gate.withheld) {
    const check = inspectBuyQualityBar(gate.row);
    if (check.clears || check.failsStored === true) return null;
    missing = (check.blockers || []).join("; ");
  }
  return {
    tool: "close_research_case",
    input: {
      outcome: "DEFERRED",
      reason: `${machine.symbol} cannot be judged against the buy bar yet: ${missing}.`,
      symbol: machine.symbol,
    },
    reason: "stored_bar_missing",
  };
}

/** Same auto call twice in a row: hand the step back to the model instead of looping. */
function repeatsLastAutoStep(run, step) {
  const fp = fingerprint(step.tool, step.input || {});
  if (run.lastAutoFingerprint === fp) return true;
  run.lastAutoFingerprint = fp;
  return false;
}

/**
 * The step code runs itself this iteration, or null when the model must answer.
 * A close step goes to the model, except a stored buy-bar
 * reject, a missing buy-bar reading, and a stored clear with no filing to read.
 *
 * @returns {{ tool: string, input: object, reason: string }|null}
 */
export function planAutoStep(run, machine) {
  if (run.opts?.traderMachine !== true || !machine || !leanLoopEnabled(run.env)) return null;
  // The last code step produced nothing: the model takes the next one.
  if (run.autoPaused) return null;
  const reject = storedBarReject(run, machine) || storedBarMissing(run, machine);
  if (reject) return repeatsLastAutoStep(run, reject) ? null : reject;
  if (machine.step === "close") {
    const qualify = storedBarQualify(run, machine);
    return qualify && !repeatsLastAutoStep(run, qualify) ? qualify : null;
  }
  let step = null;
  if (gateToolDue(run, machine)) {
    step = { ...claimGateTool(run), reason: "gate_tool" };
  } else {
    const chosen = codeChosenTool(run, machine);
    if (chosen?.tool)
      step = {
        tool: chosen.tool,
        input: chosen.input || {},
        reason: "step_tool",
      };
  }
  if (!step) return null;
  return repeatsLastAutoStep(run, step) ? null : step;
}

/** A successful close_research_case in this round of tool results. */
export function closedCaseThisRound(results) {
  return (results || []).some(
    (result) => result?.trace?.name === "close_research_case" && result.trace.ok === true
  );
}

/**
 * After a case closes, the next case starts from the first prompt: the prompt prefix stays
 * byte-identical across cases (so Ollama reuses its cache) and the old case's evidence cannot
 * leak into the next close.
 */
export function resetCaseTranscript(run) {
  if (run.opts?.traderMachine !== true || !leanLoopEnabled(run.env)) return false;
  const head = Math.max(1, Number(run.headLength) || 1);
  if (run.messages.length <= head) return false;
  run.messages.length = head;
  run.lastAutoFingerprint = null;
  return true;
}
