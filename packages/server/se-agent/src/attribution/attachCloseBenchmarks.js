import { globalBenchmarkIndex, headlineIndexForExchange } from "@buydy/se-index-catalog";
import { buildCloseAttribution } from "./benchmarkReturn.js";
import { readIndexHistory } from "./indexHistoryCache.js";

function daysBetween(start, end) {
  const a = new Date(start);
  const b = new Date(end);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000)));
}

/**
 * Fill `benchmarkAttribution` on each close from the index API. A missing provider
 * or a failed read leaves `reason: index_history_unreachable`.
 *
 * @param {Array<object>} closed
 * @param {{ getIndexDailyPoints?: Function }|null} provider
 */
export async function attachCloseBenchmarks(closed, provider) {
  const global = globalBenchmarkIndex();
  const globalPoints = global
    ? await readIndexHistory(provider, {
        marketCode: global.marketCode,
        indexSymbol: global.symbol,
      })
    : null;
  const homeCache = new Map();
  for (const outcome of closed || []) {
    const exchange =
      outcome.exchange ||
      String(outcome.buydySymbol || "")
        .split(".")
        .pop();
    const home = headlineIndexForExchange(exchange);
    let homePoints = null;
    if (!home) {
      homePoints = null;
    } else if (homeCache.has(home.symbol)) {
      homePoints = homeCache.get(home.symbol);
    } else {
      homePoints = await readIndexHistory(provider, {
        marketCode: home.marketCode,
        indexSymbol: home.symbol,
      });
      homeCache.set(home.symbol, homePoints);
    }
    const thesis = outcome.thesisPayload || {};
    const entryAt = thesis.entryAt || outcome.payload?.entryAt || null;
    const exitAt = outcome.exitAt || new Date().toISOString();
    outcome.benchmarkAttribution = buildCloseAttribution({
      entryAt,
      exitAt,
      holdingDays: daysBetween(entryAt, exitAt),
      entryPrice: thesis.entryPrice ?? outcome.payload?.entry,
      exitPrice: outcome.payload?.exit,
      costBasisUsd: outcome.costBasisUsd,
      realizedPnlUsd: outcome.realizedPnlUsd,
      globalPoints,
      homePoints,
      globalSymbol: global?.symbol || null,
      homeSymbol: home?.symbol || null,
      entrySnapshot: thesis.entrySnapshot || null,
      exitReasonCodes: outcome.exitReasonCodes,
      missingReason: home || globalPoints ? "index_history_gap" : "index_unmapped",
    });
    if (!provider) outcome.benchmarkAttribution.reason = "index_history_unreachable";
  }
}
