import { marketsBySoonestClose } from "../sessions/marketTime.js";
import { decideCloseGuard } from "../decisions/evaluateEntryDecision.js";
import { openMarketBuyCandidates } from "../decisions/openMarketBuy.js";
import { caseWasResearched } from "../research/researchCase.js";
import { confirmedSeatSymbols, provisionalSeatSymbols } from "../journal/opportunitySlate.js";

/** The close guard of the market closing soonest, or null when any open market can proceed. */
export function closeGuardWhenNoMarketCanProceed(now, threshold) {
  const open = marketsBySoonestClose(now);
  if (!open.length) return null;
  const guards = open.map((row) => decideCloseGuard(row.minutesToClose, threshold));
  if (guards.some((guard) => guard.action === "proceed")) return null;
  return guards[0];
}

export function clipAuditText(value, max) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "";
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…`;
}

/** Trimmed upper-case symbols, empty ones dropped. A non-array is []. */
export function normalizeSymbols(list) {
  return Array.isArray(list)
    ? list
        .map((s) =>
          String(s || "")
            .trim()
            .toUpperCase()
        )
        .filter(Boolean)
    : [];
}

/** A tool_use block's input, or {} when the model sent none. */
export function blockInput(block) {
  return block.input && typeof block.input === "object" ? block.input : {};
}

/** Confirmed seats only: research skips them, but may still finish a provisional seat's case. */
export function boardSymbolsOf(rows) {
  return confirmedSeatSymbols(rows);
}

/** Point the research gate at a changed board: seats to skip, and unfinished seats to take first. */
export function applyBoardToPass(pass, rows) {
  pass.boardSymbols = boardSymbolsOf(rows);
  pass.provisionalSymbols = provisionalSeatSymbols(rows);
}

/** Why an order tool must wait, or "" when it may run. */
export function orderBlockReason(seen, openCase, orderSymbol, board) {
  const named = String(orderSymbol || "")
    .trim()
    .toUpperCase();
  const ready = openMarketBuyCandidates(board || [], new Date()).some(
    (item) => item.symbol === named
  );
  const openResearch =
    openCase && caseWasResearched(openCase) && (!openCase.status || openCase.status === "OPEN");
  if (openResearch && !ready) {
    return `Close ${openCase.symbol} before an order.`;
  }
  if (!seen.has("get_broker_account_and_positions")) {
    return "Call get_broker_account_and_positions before an order.";
  }
  if (!seen.has("get_exchange_session")) {
    return "Call get_exchange_session for the symbol before an order.";
  }
  return "";
}

export function screenQueryKey(input) {
  if (typeof input?.viewId === "string" && input.viewId.trim())
    return `view:${input.viewId.trim()}`;
  const filters = Array.isArray(input?.filters) ? input.filters : [];
  const countries = Array.isArray(input?.includeCountryIsos) ? input.includeCountryIsos : [];
  const group = typeof input?.groupName === "string" ? input.groupName : "";
  return `custom:${group}:${countries.join(",")}:${JSON.stringify(filters)}`;
}

/** A nudge after one screen (or one repeated screen) that matched nothing. */
export function emptyScreenFollowUp(screens) {
  if (!Array.isArray(screens) || screens.length === 0) return "";
  if (screens.some((row) => row.matched > 0)) return "";
  const keys = new Set(screens.map((row) => row.key));
  if (keys.size >= 2) return "";
  return "That stock screen returned 0 companies. Ask a different question and call screen_stocks_heatmap again with another viewId or with custom filters and no viewId.";
}

export function addUsage(total, usage) {
  total.inputTokens += usage?.inputTokens || 0;
  total.outputTokens += usage?.outputTokens || 0;
}

export function failureKey(name, input) {
  try {
    return `${name}:${JSON.stringify(input || {})}`;
  } catch {
    // Unserializable input (e.g. a cycle): fall back to the tool name alone.
    return name;
  }
}

export function summarizeBrokerToolResult(name, result) {
  if (name === "assess_trade_decision") {
    if (!result || typeof result !== "object") return undefined;
    return {
      ok: Boolean(result.ok),
      reasons: Array.isArray(result.reasons) ? result.reasons.slice(0, 12) : [],
      notionalUsd: result.notionalUsd ?? null,
    };
  }
  if (name !== "place_limit_order" && name !== "preview_limit_order") return undefined;
  if (!result || typeof result !== "object") return undefined;
  const resp = result.ibkrResponse;
  const first = Array.isArray(resp) ? resp[0] : resp;
  const reasons = Array.isArray(result.reasons)
    ? result.reasons
    : Array.isArray(result.risk?.reasons)
      ? result.risk.reasons
      : [];
  return {
    status: result.status || result.risk?.allowed,
    ibkrOrderId: first?.order_id || first?.orderId || result.orderId || result._id || null,
    notionalUsd: result.risk?.notionalUsd ?? null,
    reasons: reasons.slice(0, 8),
  };
}

export function screenSymbolsFromResult(result) {
  const ranked = Array.isArray(result?.rankOrder) ? result.rankOrder : [];
  const fromRank = ranked.map((row) => row?.symbol).filter(Boolean);
  if (fromRank.length) return fromRank.slice(0, 8000);
  if (!Array.isArray(result?.companies)) return undefined;
  return result.companies
    .map((company) => company?.symbol)
    .filter(Boolean)
    .slice(0, 8000);
}

export function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function errorText(error) {
  return error?.message || String(error);
}
