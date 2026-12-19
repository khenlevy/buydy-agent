import { scaleAtNight } from "./nightCapacity.js";

/**
 * Generation budget for one model step. Thinking stays on and counts toward this cap.
 * The evidence being scanned stays in the prompt. This cap is only the decision:
 * a short think plus one tool call, or a short close.
 *
 * Recent steps wrote about 400 characters of thinking and no reply, then a tool call.
 * The longest think seen was about 2,000 characters. 1,120 tokens covers that plus the
 * tool call. 3,072 left room for an essay the step does not need.
 * The last two steps, and a retry when the scan cap cuts the thought off before a tool call,
 * may use the close cap.
 */
export const SCAN_REPLY_TOKENS = 1120;
export const CLOSE_REPLY_TOKENS = 1696;
/** Seat or buy write. Still a reply cap, not the 20,480 context window. */
export const DECISION_REPLY_TOKENS = 2400;

const STATIC_PLAYBOOK_MARKERS = [
  "\nGoal: find a stock or ETF opportunity",
  "\nExecute the Daily Opportunity Scan playbook:",
  "\nExecute the Ex-US Value Scan playbook:",
  "\nExecute the Portfolio Risk Review playbook:",
];

export function stripStaticPlaybookFromPrompt(text) {
  const raw = String(text || "");
  for (const marker of STATIC_PLAYBOOK_MARKERS) {
    const idx = raw.indexOf(marker);
    if (idx !== -1) return raw.slice(0, idx);
  }
  return raw;
}

export function isDecisionPrompt(text) {
  const dynamicText = stripStaticPlaybookFromPrompt(text);
  return /close_research_case|Compare with |READINESS\s+[A-Z0-9.]|assess_trade_decision/.test(
    dynamicText
  );
}

export function replyTokenBudget({
  iteration = 1,
  maxIterations = 14,
  env = process.env,
  now = new Date(),
  decision = false,
} = {}) {
  const override = Number(env?.AGENT_REPLY_TOKENS);
  if (Number.isFinite(override) && override >= 256) {
    const tokens = Math.min(2048, Math.round(override));
    return { tokens, stretch: tokens };
  }
  const closing = iteration >= Math.max(1, maxIterations - 1);
  const base = decision ? DECISION_REPLY_TOKENS : closing ? CLOSE_REPLY_TOKENS : SCAN_REPLY_TOKENS;
  const tokens = scaleAtNight(base, now);
  return {
    tokens,
    stretch: decision ? tokens : scaleAtNight(CLOSE_REPLY_TOKENS, now),
  };
}
