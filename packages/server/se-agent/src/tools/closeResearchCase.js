import { createTool } from "./createTool.js";
import { closeOpenResearchCase, nextFreshSymbol } from "../research/researchController.js";
import { RESEARCH_OUTCOMES } from "../research/researchCase.js";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { confirmedSeatSymbols, provisionalSeatSymbols } from "../journal/opportunitySlate.js";

export function createCloseResearchCaseTool() {
  return createTool({
    name: "close_research_case",
    description:
      "Close the active research case as QUALIFIED, REJECTED, DEFERRED, or ERROR. DEFERRED and REJECTED do not require a finished checklist. If the case lists Gaps, repeat every gap in the reason and say whether this name still ranks. For a fund, the gaps are the raw value and the label percentile. A label percentile follows the raw value.",
    inputSchema: {
      type: "object",
      properties: {
        outcome: { type: "string", enum: [...RESEARCH_OUTCOMES] },
        reason: { type: "string" },
        nextQuestion: { type: "string" },
      },
      required: ["outcome", "reason"],
      additionalProperties: false,
    },
    async execute(input = {}, context = {}) {
      if (!context.researchStore) {
        const err = new Error("no_research_store: Research store is not configured.");
        err.code = "no_research_store";
        throw err;
      }
      const closed = await closeOpenResearchCase(context.researchStore, {
        outcome: input.outcome,
        reason: input.reason,
        nextQuestion: input.nextQuestion,
        need: input.need || null,
        marketOpen: context.marketOpen ?? null,
        allowedSymbols: [
          ...(context.tablePeers || []).map((row) => row?.symbol),
          ...(context.initialBoardSymbols || []),
          ...(context.heldSymbols || []),
        ].filter(Boolean),
      });
      if (!closed) {
        const err = new Error(
          "no_open_case: No active research case is open. Screen or deep-dive one symbol before calling close_research_case."
        );
        err.code = "no_open_case";
        throw err;
      }
      if (closed.error) {
        const detail =
          closed.summary ||
          (Array.isArray(closed.foreign) && closed.foreign.length
            ? `Foreign symbols in reason: ${closed.foreign.join(", ")}.`
            : closed.error);
        const err = new Error(`${closed.error}: ${detail}`);
        err.code = closed.error;
        throw err;
      }
      context.lastResearchClose = closed;
      if (typeof context.onCaseClosed === "function") {
        await context.onCaseClosed(closed);
      }
      const now = new Date();
      // Provisional seats stay open to research so their cases can qualify.
      const boardSymbols = confirmedSeatSymbols(context.tablePeers || []);
      const heldSymbols = Array.isArray(context.heldSymbols) ? context.heldSymbols : [];
      const slotExclude = [...boardSymbols, ...heldSymbols];
      const nextSymbol = await nextFreshSymbol(context.researchStore, {
        skip: [...slotExclude, closed.symbol],
        slotExclude,
        provisional: provisionalSeatSymbols(context.tablePeers || []),
        fullExchanges: context.fullExchanges,
        book: context,
        now,
      }).catch(() => null);
      if (nextSymbol) {
        closed.nextSymbol = nextSymbol;
      }
      const nextSession = nextSymbol ? symbolExchangeSession(nextSymbol, now) : null;
      const nextAction = nextSymbol
        ? nextSession?.known && nextSession.isOpen === true
          ? `Next live open-market candidate is ${nextSymbol} (${nextSession.exchange} open). Call get_company_deep_dive for ${nextSymbol}.`
          : `Next pre-open candidate is ${nextSymbol}. Call get_company_deep_dive for ${nextSymbol}.`
        : "Open-market batch on this screen is finished. Call screen_stocks_heatmap with a different viewId or custom open-market filters.";
      return {
        closed: true,
        symbol: closed.symbol,
        outcome: closed.status,
        reason: closed.reason,
        nextEligibleAt: closed.nextEligibleAt,
        nextSymbol: nextSymbol || null,
        nextAction,
      };
    },
  });
}
