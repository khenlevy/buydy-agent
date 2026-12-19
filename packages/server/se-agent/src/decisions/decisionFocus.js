import { inspectBuyQualityBar, MIN_DCF_UPSIDE } from "./buyQualityBar.js";
import { finiteReading } from "../shared/numbers.js";

/**
 * One missing fact when the seat is even or one round apart.
 * A wider lead does not ask. No flipping metric means the call is complete.
 *
 * @param {{ symbol?: string, score?: number, compared?: Array<object> }} row
 * @returns {{ complete: boolean, text: string } | null}
 */
export function seatDecisionFact(row) {
  const score = finiteReading(row?.score);
  if (score == null || Math.abs(score) > 1) return null;
  const rounds = (row?.compared || []).filter(
    (item) => item?.result === "won" || item?.result === "lost" || item?.result === "tie"
  );
  if (!rounds.length) return null;
  const gap = (row?.compared || []).find(
    (item) => item?.peer && (item.result === "missing_here" || item.result === "missing_other")
  );
  if (!gap) return { complete: true, text: "The call is complete." };
  const lacks = gap.result === "missing_here" ? row.symbol : gap.otherSymbol;
  const has = gap.result === "missing_here" ? gap.otherSymbol : row.symbol;
  const shown = gap.result === "missing_here" ? gap.other : gap.value;
  const change =
    score === 0
      ? `If ${lacks} wins that round, ${row.symbol} takes the seat.`
      : "If that round goes the other way, this call becomes even.";
  const value = shown == null ? "" : ` (${shown})`;
  return {
    complete: false,
    text: `Missing ${gap.metric} on ${lacks}. ${has} has it${value}. ${change}`,
  };
}

export function missingBuyFact(row) {
  if (!row?.symbol) return null;
  const check = inspectBuyQualityBar(row);
  if (check.clears || !check.firstFailure) return null;
  const { field, kind, value } = check.firstFailure;
  if (field === "etfLabel") {
    return `${row.symbol} needs the buyback label. The buy stays off.`;
  }
  if (field === "valuationDCF.quality") {
    return `${row.symbol} needs DCF quality HIGH. The buy stays off.`;
  }
  if (field === "ValuationDCF_Upside") {
    return `Missing ValuationDCF_Upside of at least ${MIN_DCF_UPSIDE} on ${row.symbol}. The buy stays off.`;
  }
  if (kind === "absent") {
    return `Missing ${field} on ${row.symbol}. The buy stays off until it is stored and positive.`;
  }
  return `${field} on ${row.symbol} is ${value}. The buy needs it above zero.`;
}

/**
 * The comparison screen returned the whole match and this symbol was not in it.
 * @param {Array<{ name?: string, ok?: boolean, arguments?: object, listedSymbols?: string[], matchedCount?: number }>} toolCalls
 * @param {string} symbol
 */
export function comparisonScreenFact(toolCalls, symbol) {
  const wanted = String(symbol || "").toUpperCase();
  if (!wanted) return null;
  for (const call of toolCalls || []) {
    if (call?.name !== "screen_stocks_heatmap" || call.ok === false) continue;
    const args = call.arguments || {};
    if (args.viewId) continue;
    const metrics = Array.isArray(args.metrics) ? args.metrics.filter(Boolean) : [];
    if (metrics.length !== 1) continue;
    const listed = Array.isArray(call.listedSymbols)
      ? call.listedSymbols.map((item) => String(item || "").toUpperCase())
      : null;
    if (!listed) continue;
    const matched = Number(call.matchedCount);
    if (Number.isFinite(matched) && matched > listed.length) continue;
    if (listed.includes(wanted)) continue;
    return `Missing ${metrics[0]} on ${wanted}. The sector screen did not include it, so that round stays missing.`;
  }
  return null;
}
