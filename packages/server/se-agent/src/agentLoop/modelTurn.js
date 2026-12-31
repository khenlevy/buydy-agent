import { assembleModelMessages, fitPromptToContext } from "../assembleModelMessages.js";
import { maskToolsForStep } from "../research/maskToolsForStep.js";
import { postSnapshotFilingsRead } from "../research/plungeRegime.js";
import { traderResponseFormat } from "../research/traderDecision.js";
import { classifyCycleFailure } from "../agent/passReporter.js";
import { replyTokenBudget, isDecisionPrompt } from "../llm/replyBudget.js";
import { toAnthropicToolDefinitions } from "../tools/index.js";
import {
  MAX_BAD_XML_RETRIES,
  MAX_NET_RETRIES,
  NET_RETRY_WAIT_MS,
  STOPPED_TEXT,
} from "./loopConstants.js";
import { addUsage, clipAuditText, errorText, waitMs } from "./loopHelpers.js";

/** What the model call loop should do after a failed or retried model call. */
export const TURN = Object.freeze({ NEXT: "continue", STOP: "break" });

function latestUserText(messages) {
  return messages
    .filter((message) => message.role === "user")
    .slice(-1)
    .map((message) =>
      typeof message.content === "string" ? message.content : JSON.stringify(message.content)
    )
    .join("\n");
}

/** The tool definitions this step may send: masked to the trader step, or the full list. */
function stepToolDefinitions(run, machine) {
  if (!machine) return run.anthropicTools;
  return toAnthropicToolDefinitions(
    maskToolsForStep(run.tools, {
      step: machine.step,
      completedOperations: machine.completedOperations,
      newsShock: machine.newsShock === true,
      postSnapshotRead: postSnapshotFilingsRead(machine.findings),
      marketClosed: machine.marketClosed,
      ibkrReady: run.opts.ibkrReady !== false,
      haltActive: run.context.riskLimits?.haltActive === true,
    })
  );
}

/** This step's reply budget. Computed before the trader step is read, as the clock may matter. */
export function planReplyBudget(run) {
  const { env, messages } = run;
  const think = env.AGENT_LLM_THINK !== "false";
  const turnPrompt = run.iterations === 1 ? run.userMessage : latestUserText(messages);
  const budget = replyTokenBudget({
    iteration: run.iterations,
    maxIterations: run.quotas.maxIterations,
    env,
    decision: isDecisionPrompt(turnPrompt),
  });
  return { think, budget };
}

/** One model request for this step, with its token budget and tool mask fixed. */
export function prepareModelCall(run, machine, { think, budget }) {
  const { opts, env, messages } = run;
  const stepTools = stepToolDefinitions(run, machine);
  const traderTurn = opts.traderMachine === true;
  const callModel = (maxTokens, options = {}) =>
    run.completeMessages({
      apiKey: run.apiKey,
      model: run.model,
      systemPrompt: run.systemPrompt,
      messages: fitPromptToContext(assembleModelMessages(messages), { env }),
      tools: machine?.step === "close" ? [] : stepTools,
      responseFormat: traderResponseFormat(traderTurn, machine?.step),
      maxTokens,
      think: options.think ?? think,
      signal: opts.signal,
    });
  return { think, budget, callModel };
}

function reportModelError(run, llmStarted, error) {
  run.opts.onLlm?.({
    phase: "error",
    iteration: run.iterations,
    durationMs: Date.now() - llmStarted,
    error: errorText(error),
  });
}

/** A second bad tool call stops the pass; one gets a nudge and the step is retried. */
async function retryBadToolXml(run, call, llmStarted) {
  run.badXml += 1;
  try {
    return {
      response: await call.callModel(call.budget.stretch),
      usedCap: call.budget.stretch,
    };
  } catch (again) {
    reportModelError(run, llmStarted, again);
    if (classifyCycleFailure(again) !== "bad_tool_xml") throw again;
    if (run.badXml >= MAX_BAD_XML_RETRIES) {
      run.finalText =
        "The model reply was not a valid tool call. This pass stopped. The open case stays open.";
      run.stopReason = "bad_tool_call";
      return { control: TURN.STOP };
    }
    run.messages.push({
      role: "user",
      content:
        "The last reply was not a valid tool call. Call one tool. Put the name and the arguments in the tool call.",
    });
    return { control: TURN.NEXT };
  }
}

/**
 * Recover from a failed model call: a stop keeps the case open, a network blip is retried
 * (without spending a step), a bad tool call is retried once. Anything else is rethrown.
 */
async function recoverModelError(run, call, llmStarted, error) {
  if (run.aborted()) {
    run.finalText = STOPPED_TEXT;
    run.stopReason = "agent_stopped";
    return { control: TURN.STOP };
  }
  const kind = classifyCycleFailure(error);
  if (kind === "ollama_unreachable" && run.netRetries < MAX_NET_RETRIES) {
    run.netRetries += 1;
    reportModelError(run, llmStarted, error);
    await waitMs(NET_RETRY_WAIT_MS);
    run.iterations -= 1;
    return { control: TURN.NEXT };
  }
  if (kind === "bad_tool_xml" && run.badXml < MAX_BAD_XML_RETRIES) {
    return retryBadToolXml(run, call, llmStarted);
  }
  reportModelError(run, llmStarted, error);
  throw error;
}

/**
 * Ask the model once. A thinking reply truncated before any tool call is asked again with the
 * stretch budget and thinking off: with thinking on, the second try was often cut off too
 * (24 of 239 replies on 2026-12-30 came back empty, 76 minutes of model time). A decision step
 * starts at the stretch budget already, and is retried the same way.
 * Returns `{ response }`, or `{ control }` when the step must continue or the run must stop.
 */
export async function requestModelReply(run, call, llmStarted) {
  const { think, budget, callModel } = call;
  try {
    let response = await callModel(budget.tokens);
    let usedCap = budget.tokens;
    if (think && response.truncated && !(response.toolUseBlocks || []).length) {
      usedCap = budget.stretch;
      response = await callModel(budget.stretch, { think: false });
    }
    return { response, usedCap };
  } catch (error) {
    return recoverModelError(run, call, llmStarted, error);
  }
}

/** Audit the reply, count its tokens, and append it to the transcript. */
export function acceptModelReply(run, response, usedCap, llmStarted) {
  response.replyCap = usedCap;
  run.opts.onLlm?.({
    phase: "ok",
    iteration: run.iterations,
    durationMs: Date.now() - llmStarted,
    stopReason: response.stopReason,
    replyCap: response.replyCap || null,
    text: clipAuditText(response.text, 6000),
    thinking: clipAuditText(response.thinking, 8000),
  });
  addUsage(run.usage, response.usage);
  run.stopReason = response.stopReason;
  run.messages.push({ role: "assistant", content: response.content });
}
