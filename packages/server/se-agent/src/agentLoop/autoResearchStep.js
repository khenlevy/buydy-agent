// Steps code can take without asking the model: the research tool it already picked, or a reject
// the stored buy bar already decided. Only the close judgment goes to the model.
import { buyCaseGate } from "../decisions/buyCaseGate.js";
import { inspectBuyQualityBar } from "../decisions/buyQualityBar.js";
import { fingerprint } from "../research/researchCase.js";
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

/** Same auto call twice in a row: hand the step back to the model instead of looping. */
function repeatsLastAutoStep(run, step) {
  const fp = fingerprint(step.tool, step.input || {});
  if (run.lastAutoFingerprint === fp) return true;
  run.lastAutoFingerprint = fp;
  return false;
}

/**
 * The step code runs itself this iteration, or null when the model must answer.
 * A close step always goes to the model, except a stored buy-bar reject.
 *
 * @returns {{ tool: string, input: object, reason: string }|null}
 */
export function planAutoStep(run, machine) {
  if (run.opts?.traderMachine !== true || !machine || !leanLoopEnabled(run.env)) return null;
  // The last code step produced nothing: the model takes the next one.
  if (run.autoPaused) return null;
  const reject = storedBarReject(run, machine);
  if (reject) return repeatsLastAutoStep(run, reject) ? null : reject;
  if (machine.step === "close") return null;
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
