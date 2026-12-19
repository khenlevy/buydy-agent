// Entry preflight: the early answers before any load (non-buy, disabled, no symbol, close guard, no provider).
import { upperText } from "../../shared/text.js";
import { decideCloseGuard } from "./closeGuard.js";

const SKIPPED = Object.freeze({ ok: true, reasons: [], checks: {}, skipped: true });

function refused(reason) {
  return { ok: false, reasons: [reason], checks: {}, skipped: false };
}

function closeGuardExit(input, candidateSymbol) {
  if (input.minutesRemaining == null) return null;
  const closeGuard = decideCloseGuard(input.minutesRemaining, input.closeGuardMinutes);
  if (closeGuard.action === "closed") {
    return {
      ok: false,
      reasons: ["market_closed"],
      closeGuard,
      checks: {},
      skipped: false,
      candidateSymbol,
    };
  }
  if (closeGuard.action === "skip_read") {
    return {
      ok: false,
      reasons: [],
      closeGuard,
      checks: {},
      skipped: false,
      skippedRead: true,
      candidateSymbol,
    };
  }
  return null;
}

/**
 * The early result for this order, or `{ candidateSymbol }` when the full entry checks must run.
 *
 * @param {object} input evaluateEntryDecision input.
 * @param {object} order
 * @param {object} limits Entry limits merged over the defaults.
 * @returns {{ exit: object } | { candidateSymbol: string }}
 */
export function entryPreflight(input, order, limits) {
  if (upperText(order.side) !== "BUY") return { exit: { ...SKIPPED } };
  if (limits.requireEntryDecision === false) return { exit: { ...SKIPPED } };
  const candidateSymbol = upperText(order.buydySymbol || order.symbol);
  if (!candidateSymbol) return { exit: refused("symbol_required") };
  const guard = closeGuardExit(input, candidateSymbol);
  if (guard) return { exit: guard };
  if (!input.provider || !input.broker) return { exit: refused("entry_decision_unavailable") };
  return { candidateSymbol };
}
