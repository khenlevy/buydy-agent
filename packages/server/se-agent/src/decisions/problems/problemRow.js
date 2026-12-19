import { upperSymbol } from "../../shared/upperSymbol.js";

export const OPEN_MARKET_PATH = "screen.openMarket";
export const API_AUTH_PATH = "api.auth";
export const RESEARCH_CLOSE_PATH = "research.close";
export const SALE_REASON_PATH = "sale.reason";
export const SALE_REALIZED_PATH = "sale.realized";
export const PROBLEM_TEXT_CAP = 400;

export const upper = upperSymbol;

/**
 * One decision problem row. The id is symbol, decision, and the located field or path.
 * Screen rows key on the path; every other decision keys on the field.
 */
export function problemRow({ symbol, decision, kind, locator, problem, reasonCode = null }) {
  const located = locator || {};
  const key = decision === "screen" ? located.path || located.field : located.field || located.path;
  return {
    id: `${symbol}:${decision}:${key || "missing"}`,
    symbol,
    decision,
    kind,
    field: located.field || null,
    path: located.path || null,
    collection: located.collection || null,
    job: located.job || null,
    reasonCode: reasonCode || null,
    problem,
  };
}

/** Present key for an open market that kept its slice. */
export function openMarketId(exchange) {
  return `${exchange}:screen:${OPEN_MARKET_PATH}`;
}

/** Symbol named by a tool call's arguments, upper-cased. */
export function callSymbol(call) {
  return upper(call?.arguments?.buydySymbol || call?.arguments?.symbol);
}
