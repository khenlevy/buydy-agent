import { collectDecisionProblems } from "@buydy/se-agent";

/**
 * Screen trace in the shape openMarketScreenProblems already reads.
 * A count of 0 files OPEN_MARKET_THIN. A count of at least 1 resolves it.
 *
 * @param {Array<{ exchange?: string, symbols?: string[] }>} entries
 */
export function screenTraceFromBatch(entries = []) {
  const parts = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const exchange = String(entry?.exchange || "").trim();
    if (!exchange) continue;
    const count = (entry.symbols || []).filter(Boolean).length;
    parts.push(`${exchange} ${count}`);
  }
  if (!parts.length) return null;
  return {
    name: "screen_stocks_heatmap",
    ok: true,
    summary: `Quick pass over open markets: ${parts.join(", ")}.`,
  };
}

function copyStructuredGaps(call) {
  if (!call || typeof call !== "object") return call;
  if (Array.isArray(call.metricGaps) || Array.isArray(call.metricPresent)) return call;
  const content = call.content;
  if (!content || typeof content !== "object") return call;
  return {
    ...call,
    ...(Array.isArray(content.metricGaps) ? { metricGaps: content.metricGaps } : {}),
    ...(Array.isArray(content.metricPresent) ? { metricPresent: content.metricPresent } : {}),
  };
}

/**
 * Facts the decision queue can read after the model no longer chooses the screen or the close.
 * Distilled prompt lines and lessons are ignored. A withheld stale upside is not a ticket.
 *
 * @param {{ opportunities?: object[], toolCalls?: object[], orderAttempts?: object[], closes?: object[], preparedEntries?: object[], barRefusals?: object[] }} input
 */
export function passDecisionFacts(input = {}) {
  const refusals = (Array.isArray(input.barRefusals) ? input.barRefusals : []).filter(Boolean);
  const refusedSymbols = new Set(
    refusals
      .map((row) =>
        String(row?.symbol || "")
          .trim()
          .toUpperCase()
      )
      .filter(Boolean)
  );
  const opportunities = [
    ...(Array.isArray(input.opportunities) ? input.opportunities : []),
    ...refusals,
  ];
  const toolCalls = (Array.isArray(input.toolCalls) ? input.toolCalls : [])
    .filter((call) => {
      if (call?.name !== "close_research_case") return true;
      if (String(call.arguments?.outcome || "").toUpperCase() !== "QUALIFIED") return true;
      const symbol = String(call.arguments?.symbol || call.arguments?.buydySymbol || "")
        .trim()
        .toUpperCase();
      return !symbol || !refusedSymbols.has(symbol);
    })
    .map(copyStructuredGaps);
  const sawHeatmap = toolCalls.some(
    (call) => call?.name === "screen_stocks_heatmap" && call.ok !== false
  );
  if (!sawHeatmap) {
    const trace = screenTraceFromBatch(input.preparedEntries);
    if (trace) toolCalls.push(trace);
  }
  const orderAttempts = Array.isArray(input.orderAttempts) ? input.orderAttempts : [];
  const closes = Array.isArray(input.closes) ? input.closes : [];
  const collected = collectDecisionProblems({
    opportunities,
    toolCalls,
    orderAttempts,
    closes,
  });
  return { opportunities, toolCalls, orderAttempts, closes, collected };
}
