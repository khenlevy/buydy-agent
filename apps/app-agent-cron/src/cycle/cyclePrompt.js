import { formatLessonsForPrompt, formatMemoryForPrompt, formatSeatNames } from "@buydy/se-agent";
import {
  assembleBookBlock,
  assembleControlTail,
  assembleMemoryPrefix,
  buildCycleContext,
  formatPreparedBatch,
} from "../cycleContext.js";

export const IBKR_LOGGED_OUT_NOTE =
  "\nIBKR gateway session is logged out. Orders are refused. A local paper fill is not a broker order. Keep researching. The next order is sent only after the gateway session is authenticated.\n";

function controlTailFor(state) {
  if (!state.memoryForPrompt) return "";
  const compactSource = state.screenExpired
    ? { ...state.memoryForPrompt, investigating: null }
    : state.memoryForPrompt;
  return assembleControlTail({
    screenExpired: state.screenExpired,
    compact: formatMemoryForPrompt(compactSource),
    lessonsBlock: formatLessonsForPrompt(compactSource),
  });
}

/**
 * The trader user message: policy and seats, dossier and case, board comparison, book,
 * control tail, and the logged-out note.
 *
 * @param {object} state cycle state
 * @param {{ broker: string, ready: boolean }} session
 * @param {Date} [at]
 */
export function buildTraderUserMessage(state, session, at = new Date()) {
  const haltNote = session.broker === "ibkr" && !session.ready ? IBKR_LOGGED_OUT_NOTE : "";
  const memoryPrefix = assembleMemoryPrefix({
    policyBlock: state.policyBlock,
    seatsBlock: formatSeatNames(state.savedPicks?.opportunities || state.boardSymbols),
  });
  const bookBlock = assembleBookBlock({
    budgetBlock: state.budgetBlock,
    preopenBlock: state.preopenBlock,
    batchBlock: state.caseOpen ? "" : formatPreparedBatch(state.preparedEntries),
  });
  const { text } = buildCycleContext({
    at,
    policyBlock: memoryPrefix,
    dossierBlock: state.dossierBlock,
    caseReceipt: state.caseReceipt,
    comparison: state.comparison,
    bookBlock,
    controlTail: controlTailFor(state),
    haltNote,
  });
  return text;
}
