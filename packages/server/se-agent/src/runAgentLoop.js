import { createRunState } from "./agentLoop/runState.js";
import { runIteration } from "./agentLoop/runIteration.js";
import { finishRun } from "./agentLoop/finishRun.js";
import { TURN } from "./agentLoop/modelTurn.js";

/**
 * The agent loop: one model call per step, its tools run through the research gate, until the
 * model answers, a quota or stop is hit, or (`untilStop`) the caller aborts.
 *
 * Each step also settles open-market sells and buys in code before the model is asked; the
 * model never places an order by hand. See `agentLoop/` for each stage.
 *
 * @param {Object} opts
 * @param {string} opts.userMessage
 * @param {Array<Object>} [opts.conversationHistory]
 * @param {Array<{ name: string, description: string, input_schema: object, execute: Function }>} opts.tools
 * @param {string} [opts.systemPrompt]
 * @param {number} [opts.maxIterations]
 * @param {ReturnType<typeof import("./context/agentExecutionContext.js").createAgentExecutionContext>} [opts.context]
 * @param {Object} [opts.principal]
 * @param {string} [opts.llmProvider] `"ollama"` | `"vllm"` | `"openai"` | `"openrouter"` | `"deepseek"` | `"anthropic"`
 * @param {string} [opts.model]
 * @param {string} [opts.llmBaseUrl]
 * @param {Function} [opts.completeMessages]
 * @param {NodeJS.ProcessEnv} [opts.env]
 */
export async function runAgentLoop(opts) {
  const run = createRunState(opts);
  while (!run.aborted() && (run.untilStop || run.iterations < run.quotas.maxIterations)) {
    const control = await runIteration(run);
    if (control === TURN.STOP) break;
  }
  return finishRun(run);
}
