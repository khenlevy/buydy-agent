// Shrinks a prompt under the context budget one trim step at a time (max 40 passes).
import { contextTokenBudget, estimatePromptTokens } from "./promptBudget.js";
import { TRIM_STEPS } from "./trimSteps.js";

const MAX_PASSES = 40;

/** The first step that can shrink the list, applied; null when none can. */
function applyFirstTrim(messages) {
  for (const step of TRIM_STEPS) {
    const trimmed = step(messages);
    if (trimmed) return trimmed;
  }
  return null;
}

/**
 * Keep the board comparison and working memory whole.
 * Older tool digests, dossier lines, and long unreadable filing notes go first.
 *
 * @param {Array<object>} messages
 * @param {{ env?: NodeJS.ProcessEnv, budgetTokens?: number }} [options]
 */
export function fitPromptToContext(messages, options = {}) {
  let next = Array.isArray(messages) ? messages : [];
  const budget = Number.isFinite(options.budgetTokens)
    ? options.budgetTokens
    : contextTokenBudget(options.env);
  for (let pass = 0; pass < MAX_PASSES && estimatePromptTokens(next) > budget; pass += 1) {
    const trimmed = applyFirstTrim(next);
    if (!trimmed) break;
    next = trimmed;
  }
  return next;
}
