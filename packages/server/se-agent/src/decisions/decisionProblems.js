import { comparisonScreenFact } from "./decisionFocus.js";
import { unclearDecisionProblems } from "./problems/buyProblems.js";
import { metricLocator } from "./problems/metricLocator.js";
import { callSymbol, problemRow, RESEARCH_CLOSE_PATH, upper } from "./problems/problemRow.js";
import {
  apiAuthFromToolCall,
  openMarketScreenProblems,
  researchCloseProblem,
} from "./problems/toolCallProblems.js";
import {
  orderAttemptProblem,
  PLACED_ORDER_PATHS,
  saleCloseFacts,
} from "./problems/tradeProblems.js";
import { finiteReading } from "../shared/numbers.js";

export { metricLocator } from "./problems/metricLocator.js";
export { unclearDecisionProblems } from "./problems/buyProblems.js";
export { screenCoverage } from "./problems/screenCoverage.js";
export {
  apiAuthFromToolCall,
  openMarketScreenProblems,
  researchCloseProblem,
} from "./problems/toolCallProblems.js";
export { orderAttemptProblem, saleCloseFacts } from "./problems/tradeProblems.js";
export { mergeDecisionProblems, openAbsentByField } from "./problems/mergeProblems.js";

const HEATMAP_SCREENS = new Set(["screen_stocks_heatmap", "screen_etf_heatmap"]);

function newCollection() {
  return {
    incoming: [],
    buySymbols: new Set(),
    seatSymbols: new Set(),
    present: new Set(),
    openMarketProblems: [],
    orderSymbols: new Set(),
  };
}

function addFacts(state, { problems, present }) {
  state.incoming.push(...problems);
  for (const key of present) state.present.add(key);
}

function presentFromSigns(row, symbol, present) {
  for (const [key, value] of Object.entries(row?.signs || {})) {
    if (finiteReading(value) == null) continue;
    present.add(`${symbol}:${metricLocator(key).path}`);
  }
}

function collectOpportunity(state, row) {
  const symbol = upper(row?.symbol);
  if (!symbol) return;
  if (row.signs && typeof row.signs === "object") {
    state.buySymbols.add(symbol);
    presentFromSigns(row, symbol, state.present);
  }
  if (Array.isArray(row.compared) && row.compared.length) {
    state.seatSymbols.add(symbol);
    for (const item of row.compared) {
      const other = upper(item?.otherSymbol);
      if (other) state.seatSymbols.add(other);
    }
  }
  state.incoming.push(...unclearDecisionProblems(row));
}

function collectResearchClose(state, call) {
  if (call.name !== "close_research_case") return;
  if (call.ok === false) {
    const closeProblem = researchCloseProblem(call);
    if (closeProblem) state.incoming.push(closeProblem);
    return;
  }
  const closedSymbol = callSymbol(call);
  if (closedSymbol) state.present.add(`${closedSymbol}:${RESEARCH_CLOSE_PATH}`);
}

/** A single-metric heatmap screen that left out a seated name files that metric as absent. */
function collectScreenOmissions(state, call, opportunities) {
  if (!HEATMAP_SCREENS.has(call.name)) return;
  for (const row of opportunities) {
    const fact = comparisonScreenFact([call], row?.symbol);
    if (!fact) continue;
    const metric = Array.isArray(call.arguments?.metrics) ? call.arguments.metrics[0] : null;
    if (!metric) continue;
    const symbol = upper(row.symbol);
    const locator = metricLocator(metric);
    state.incoming.push(
      problemRow({
        symbol,
        decision: "screen",
        kind: "absent",
        locator,
        problem: `Missing ${metric} on ${symbol}. ${locator.path} is absent. The screen did not include it.`,
      })
    );
  }
}

function collectToolCall(state, call, opportunities) {
  if (!call) return;
  addFacts(state, apiAuthFromToolCall(call));
  collectResearchClose(state, call);
  if (call.ok === false) return;
  const gaps = Array.isArray(call.metricGaps) ? call.metricGaps : [];
  state.incoming.push(...gaps);
  for (const key of call.metricPresent || []) state.present.add(String(key));
  if (call.name === "screen_stocks_heatmap") {
    const openMarket = openMarketScreenProblems(call);
    state.openMarketProblems.push(...openMarket.problems);
    for (const key of openMarket.present) state.present.add(key);
  }
  collectScreenOmissions(state, call, opportunities);
}

function collectOrderAttempt(state, attempt) {
  const symbol = upper(attempt?.symbol);
  if (symbol) state.orderSymbols.add(symbol);
  if (attempt?.placed === true && symbol) {
    for (const path of PLACED_ORDER_PATHS) state.present.add(`${symbol}:${path}`);
  }
  const problem = orderAttemptProblem(attempt);
  if (problem) state.incoming.push(problem);
}

function uniqueById(problems) {
  const unique = new Map();
  for (const problem of problems) {
    if (problem?.id) unique.set(problem.id, problem);
  }
  return [...unique.values()];
}

/**
 * Incoming problems plus the symbols and paths this pass actually re-read.
 * A path in `present` means that stored field was seen, so an older absent row can close.
 * @param {{ opportunities?: Array<object>, toolCalls?: Array<object>, closes?: Array<object>, orderAttempts?: Array<object> }} input
 */
export function collectDecisionProblems(input = {}) {
  const state = newCollection();
  const opportunities = input.opportunities || [];
  for (const row of opportunities) collectOpportunity(state, row);
  for (const call of input.toolCalls || []) collectToolCall(state, call, opportunities);
  addFacts(state, saleCloseFacts(input.closes));
  for (const attempt of input.orderAttempts || []) collectOrderAttempt(state, attempt);
  // A thin open market is filed only when no call in this pass kept its slice.
  for (const problem of state.openMarketProblems) {
    if (!problem?.id || state.present.has(problem.id)) continue;
    state.incoming.push(problem);
  }
  const { buySymbols, seatSymbols, orderSymbols, present } = state;
  return {
    incoming: uniqueById(state.incoming),
    buySymbols,
    seatSymbols,
    orderSymbols,
    present,
  };
}
