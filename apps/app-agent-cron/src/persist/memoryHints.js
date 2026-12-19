import { focusForClosedCase, rememberLesson, settlePass } from "@buydy/se-agent";

const CUT_STOP_REASONS = new Set([
  "quota_tokens_exceeded",
  "quota_tool_calls_exceeded",
  "max_iterations",
]);
const TRAIL_KEPT = 8;
const LESSONS_KEPT = 8;

function symbolFromArgs(args) {
  if (!args || typeof args !== "object") return null;
  if (args.buydySymbol) return String(args.buydySymbol);
  if (args.symbol) return String(args.symbol);
  if (Array.isArray(args.symbols) && args.symbols[0]) return String(args.symbols[0]);
  return null;
}

function isInvalidatedThesis(call, args) {
  return (
    call.name === "upsert_trader_thesis" &&
    call.ok !== false &&
    args.status === "invalidated" &&
    args.oneLiner
  );
}

/** Walk the tool calls once: trail rows, last symbol and view, intent focus, and lessons. */
function walkToolCalls(toolCalls, lessons, cycleCount) {
  const walk = { intentFocus: "", intentType: "", investigating: null, lastView: null, trail: [] };
  for (const call of toolCalls) {
    const args = call.arguments || {};
    const symbol = symbolFromArgs(args);
    if (symbol) walk.investigating = symbol;
    if (args.viewId) walk.lastView = String(args.viewId);
    walk.trail.push({
      tool: call.name,
      symbol,
      viewId: args.viewId ? String(args.viewId) : null,
      ok: call.ok !== false,
    });
    if (call.name === "record_order_intent" && call.ok !== false) {
      walk.intentType = String(args.type || "");
      if (args.lesson) rememberLesson(lessons, args.lesson, cycleCount);
      if (args.nextFocus) walk.intentFocus = String(args.nextFocus);
    }
    if (isInvalidatedThesis(call, args)) rememberLesson(lessons, args.oneLiner, cycleCount);
  }
  return walk;
}

/** Focus after a pass that hit a quota or step cap with no intent focus. */
function cutFocus({ investigating, lastView }, prev) {
  if (investigating) {
    return `Stay on ${investigating}. Do not rerun ${lastView || "the last screen"}. Next fact: peer rank or filings.`;
  }
  if (lastView) {
    return `Do not rerun ${lastView}. Open one symbol from that screen, or use a different view.`;
  }
  return prev.nextFocus || "";
}

function repeatedEvidenceFocus(passEnd, nextSymbol) {
  const symbol = passEnd.symbol || "that name";
  const tool = passEnd.tool || "evidence";
  return nextSymbol
    ? `Do not request the saved ${tool} for ${symbol} again. Research ${nextSymbol}.`
    : `Do not request the saved ${tool} for ${symbol} again. Research a different name.`;
}

/** A repeated-evidence stop or a closed case overrides the focus; a close may queue a catalog need. */
function settledFocus(result, settled, nextFocus) {
  const closedCase = result.researchClose;
  if (result.passEnd?.reason === "REPEATED_EVIDENCE") {
    return { nextFocus: repeatedEvidenceFocus(result.passEnd, settled.nextSymbol) };
  }
  if (closedCase?.status && closedCase.status !== "OPEN") {
    const closedFocus = focusForClosedCase(closedCase, settled.nextSymbol);
    return {
      nextFocus: closedFocus.nextFocus,
      pendingCatalogNeed: closedFocus.pendingCatalogNeed || undefined,
    };
  }
  return { nextFocus };
}

/** How the pass ended: a quota or step cap, or a `Stopped:` answer, is a cut. */
function passEnding(result) {
  const stopReason = result.stopReason || "";
  const answer = typeof result.answer === "string" ? result.answer.trim() : "";
  return {
    stopReason,
    answer,
    cut: CUT_STOP_REASONS.has(stopReason) || answer.startsWith("Stopped:"),
  };
}

function cutSummary({ stopReason, investigating, kept, nextFocus }) {
  const toolLine = kept
    .map((row) => [row.tool, row.viewId, row.symbol].filter(Boolean).join(" "))
    .join("; ");
  return `Pass ended (${stopReason || "cut"}). Investigating ${investigating || "none"}. Tools: ${toolLine || "none"}. ${nextFocus}`;
}

/**
 * Working-memory hints from one pass: lessons, next focus, trail, and the cycle summary line.
 * `pendingCatalogNeed` stays `undefined` unless a closed case asked for one.
 *
 * @param {Array<object>} toolCalls
 * @param {object} prev stored working memory
 * @param {object} result agent loop result
 */
export function extractMemoryHints(toolCalls = [], prev = {}, result = {}) {
  const cycleCount = (Number(prev.cycleCount) || 0) + 1;
  const lessons = [...(Array.isArray(prev.lessons) ? prev.lessons : [])];
  const walk = walkToolCalls(toolCalls, lessons, cycleCount);
  const { stopReason, answer, cut } = passEnding(result);
  const kept = walk.trail.slice(-TRAIL_KEPT);
  const intentFocus = !walk.intentFocus && cut ? cutFocus(walk, prev) : walk.intentFocus;
  const settled = settlePass(result, {
    investigating: walk.investigating || prev.investigating || null,
  });
  const focus = settledFocus(result, settled, intentFocus);
  const nextFocus = focus.nextFocus || prev.nextFocus || "";
  const summary = cut
    ? cutSummary({ stopReason, investigating: settled.investigating, kept, nextFocus })
    : answer;
  return {
    lessons: lessons.filter(Boolean).slice(0, LESSONS_KEPT),
    nextFocus,
    pendingCatalogNeed: focus.pendingCatalogNeed,
    intentType: walk.intentType,
    investigating: settled.investigating,
    trail: kept.length > 0 ? kept : prev.trail || [],
    summary,
  };
}
