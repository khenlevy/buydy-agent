import { exchangeLabel } from "../../sessions/exchangeSessions.js";
import {
  API_AUTH_PATH,
  callSymbol,
  OPEN_MARKET_PATH,
  openMarketId,
  PROBLEM_TEXT_CAP,
  problemRow,
  RESEARCH_CLOSE_PATH,
} from "./problemRow.js";

const NAMED_CLOSE_REASON =
  /^(BRIEFING_GAP|BRIEFING_CONTRADICTION|NO_OPEN_CASE|no_open_case|DECISION_SYMBOL_MISMATCH)/i;

function closeReasonCode(error) {
  const named = String(error || "").match(NAMED_CLOSE_REASON);
  return named ? named[1].toUpperCase() : "CLOSE_REFUSED";
}

/**
 * A refused research close. The metric file never saw these, so a fix-decisions
 * pass could not tell a missing field from a reason that skipped the gap phrases.
 * @param {object} call
 */
export function researchCloseProblem(call) {
  if (call?.name !== "close_research_case" || call.ok !== false) return null;
  const error = String(call.error || "");
  const reasonCode = closeReasonCode(error);
  const symbol = callSymbol(call) || "RESEARCH";
  return problemRow({
    symbol,
    decision: "close",
    kind: "absent",
    locator: {
      field: reasonCode,
      path: RESEARCH_CLOSE_PATH,
      collection: "agent_trader_journal",
      job: "close_research_case",
    },
    reasonCode,
    problem: `${symbol} research close was refused (${reasonCode}). ${error}`.slice(
      0,
      PROBLEM_TEXT_CAP
    ),
  });
}

function apiRoute(hop) {
  const route = String(hop?.path || "").split("?")[0];
  if (!route.startsWith("/api/")) return "";
  return route.slice(0, 180);
}

function apiAuthProblem(symbol, hop, route, status) {
  return problemRow({
    symbol,
    decision: "read",
    kind: "absent",
    locator: {
      field: route,
      path: API_AUTH_PATH,
      collection: "stocks-api",
      job: "stocks-agent-service-token",
    },
    reasonCode: status === 403 ? "API_FORBIDDEN" : "API_NOT_SIGNED_IN",
    problem:
      `${symbol} ${hop.method || "GET"} ${route} returned ${status}. The agent service token was missing or refused.`.slice(
        0,
        PROBLEM_TEXT_CAP
      ),
  });
}

/**
 * A stocks API hop the agent made that came back signed-out or forbidden.
 * A later 2xx on the same symbol and route closes the row.
 * @param {object} call
 */
export function apiAuthFromToolCall(call) {
  const problems = [];
  const present = [];
  const symbol = callSymbol(call) || "API";
  for (const hop of Array.isArray(call?.traffic) ? call.traffic : []) {
    if (hop?.kind !== "api") continue;
    const route = apiRoute(hop);
    if (!route) continue;
    const status = Number(hop.status);
    if (status >= 200 && status < 300) present.push(`${API_AUTH_PATH}:${symbol}:${route}`);
    else if (status === 401 || status === 403)
      problems.push(apiAuthProblem(symbol, hop, route, status));
  }
  return { problems, present };
}

function sweepCounts(summary) {
  const match = String(summary || "").match(/Quick pass over open markets:\s*([^.]+)/);
  const counts = new Map();
  if (!match) return counts;
  for (const part of match[1].split(",")) {
    const bits = part.trim().split(/\s+/);
    if (bits.length < 2) continue;
    const count = Number(bits.pop());
    const suffix = bits.join(" ").toUpperCase();
    if (!suffix || !Number.isFinite(count)) continue;
    const key = exchangeLabel(suffix).exchange || suffix;
    counts.set(key, (counts.get(key) || 0) + count);
  }
  return counts;
}

function thinMarketProblem(exchange) {
  const label = exchangeLabel(exchange);
  return problemRow({
    symbol: exchange,
    decision: "screen",
    kind: "absent",
    locator: {
      field: exchange,
      path: OPEN_MARKET_PATH,
      collection: "exchange_symbols",
      job: "screen_stocks_heatmap",
    },
    reasonCode: "OPEN_MARKET_THIN",
    problem: `${label.region || exchange} ${exchange} is open and the stock screen kept 0 names. An open market must keep its top slice.`,
  });
}

/**
 * An open exchange the quick-pass sentence named with a count of 0.
 * A sentence that omits an exchange does not judge it. A named count of at least 1 is the slice.
 * @param {object} call
 */
export function openMarketScreenProblems(call) {
  const problems = [];
  const present = [];
  if (call?.name !== "screen_stocks_heatmap" || call.ok === false) return { problems, present };
  for (const [exchange, count] of sweepCounts(call.summary)) {
    if (count >= 1) present.push(openMarketId(exchange));
    else problems.push(thinMarketProblem(exchange));
  }
  return { problems, present };
}
