import {
  comparisonScreenFact,
  missingBuyFact,
  readinessAfterClose,
  readinessSymbol,
  seatDecisionFact,
  settleCatalogNeed,
  settleReadinessPass,
  symbolExchangeSession,
} from "@buydy/se-agent";
import { readAcceptedCatalogTopics } from "../catalogNeedLedger.js";

const ORDER_INTENT_TYPES = new Set(["skip", "hold", "place"]);
const CALL_COMPLETE = "The call is complete.";

function seatedFocus(hints, seat, toolCalls, symbol) {
  const screenFact = comparisonScreenFact(toolCalls, symbol);
  if (screenFact) hints.nextFocus = screenFact;
  else if (!seat.complete) hints.nextFocus = seat.text;
  else {
    const rest = String(hints.nextFocus || "").trim();
    hints.nextFocus = rest.startsWith(CALL_COMPLETE) ? rest : `${CALL_COMPLETE} ${rest}`.trim();
  }
}

function isQualityBarMiss(readiness, symbol) {
  return (
    readiness?.reason === "quality_bar" &&
    readiness.symbol &&
    symbol &&
    String(readiness.symbol).toUpperCase() === symbol
  );
}

/** Focus on the closed name: its seat comparison, or the missing buy-bar fact. Mutates `hints`. */
function applyDecisionFocus(hints, opportunities, closedCase, toolCalls, readiness) {
  const symbol = String(closedCase?.symbol || "").toUpperCase();
  const seated = (opportunities || []).find(
    (row) => String(row?.symbol || "").toUpperCase() === symbol
  );
  const seat = seated ? seatDecisionFact(seated) : null;
  if (seat) {
    seatedFocus(hints, seat, toolCalls, symbol);
    return;
  }
  if (isQualityBarMiss(readiness, symbol)) {
    const row = (opportunities || []).find((item) => item.symbol === readiness.symbol);
    const fact = missingBuyFact(row);
    if (fact) hints.nextFocus = fact;
  }
}

function assessedSymbol(toolCalls, symbol) {
  return toolCalls.some(
    (call) =>
      call.name === "assess_trade_decision" &&
      call.ok !== false &&
      String(call.arguments?.buydySymbol || call.arguments?.symbol || "").toUpperCase() === symbol
  );
}

/**
 * Settle the buy-readiness offer and the next focus after a pass. Mutates `hints.nextFocus`.
 *
 * @param {object} input
 * @returns {object|null} the readiness offer to store
 */
export function settleReadinessFocus({
  hints,
  prev,
  result,
  slate,
  closedCase,
  halt,
  screenLeader,
  heldSymbolSet,
  workingBuySymbolSet,
}) {
  const toolCalls = result.toolCalls || [];
  let lastReadiness = prev.lastReadiness || null;
  const symbol = readinessSymbol(prev.nextFocus);
  if (symbol) {
    lastReadiness = settleReadinessPass({
      previousFocus: prev.nextFocus,
      lastOffer: prev.lastReadiness || null,
      session: symbolExchangeSession(symbol),
      assessed: assessedSymbol(toolCalls, symbol),
      intentType: hints.intentType,
      passFinished: Boolean(toolCalls.length || result.stopReason),
    });
  }
  if (ORDER_INTENT_TYPES.has(hints.intentType) && !symbol) return lastReadiness;
  const readiness = readinessAfterClose({
    slate: slate.opportunities,
    closedSymbol: closedCase?.symbol || "",
    sessionFor: (name) => symbolExchangeSession(name),
    screenLeader,
    haltActive: Boolean(halt.active) && halt.reason !== "ibkr_expired",
    previousFocus: prev.nextFocus,
    lastOffer: lastReadiness,
    heldSymbols: heldSymbolSet,
    workingSymbols: workingBuySymbolSet,
  });
  if (readiness.mode === "size") hints.nextFocus = readiness.nextFocus;
  else if (String(hints.nextFocus || "").startsWith("READINESS ")) hints.nextFocus = "";
  else applyDecisionFocus(hints, slate.opportunities, closedCase, result.toolCalls, readiness);
  return readiness.lastOffer;
}

/**
 * Settle the pending catalog need against accepted auto-heal topics. Mutates `hints`.
 *
 * @param {{ hints: object, prev: object, result: object, closedCase?: object, heldSymbolSet: Set<string> }} input
 */
export function settleCatalogFocus({ hints, prev, result, closedCase, heldSymbolSet }) {
  if (result.catalogNeedConsumed && hints.pendingCatalogNeed === undefined) {
    hints.pendingCatalogNeed = null;
  }
  const catalog = settleCatalogNeed(
    {
      nextFocus: hints.nextFocus,
      pendingCatalogNeed:
        hints.pendingCatalogNeed !== undefined
          ? hints.pendingCatalogNeed
          : prev.pendingCatalogNeed || null,
    },
    {
      acceptedTopics: readAcceptedCatalogTopics(),
      occupied: heldSymbolSet,
      qualifiedSymbol: closedCase?.status === "QUALIFIED" ? closedCase.symbol : "",
    }
  );
  hints.nextFocus = catalog.nextFocus;
  hints.pendingCatalogNeed = catalog.pendingCatalogNeed;
}
