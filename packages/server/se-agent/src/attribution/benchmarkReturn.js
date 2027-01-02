const GAP_MS = 5 * 24 * 60 * 60 * 1000;

function timeOf(value) {
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at.getTime();
}

/**
 * Last stored point on or before `isoDate`. Null when the nearest prior point
 * is more than five calendar days earlier, or the series has not started.
 *
 * @param {Array<{ date?: string, value?: number }>} points
 * @param {string} isoDate
 */
export function pointOnOrBefore(points, isoDate) {
  const target = timeOf(isoDate);
  if (target == null) return null;
  let best = null;
  for (const point of points || []) {
    const at = timeOf(point?.date);
    const value = Number(point?.value);
    if (at == null || at > target || !Number.isFinite(value)) continue;
    if (!best || at > best.at) best = { at, date: point.date, value };
  }
  if (!best || target - best.at > GAP_MS) return null;
  return { date: best.date, value: best.value };
}

/**
 * Percent return of an index between two timestamps. Null when either end is missing.
 *
 * @returns {{ startDate: string, endDate: string, startValue: number, endValue: number, returnPct: number } | null}
 */
export function benchmarkWindowReturn(points, entryAtIso, exitAtIso) {
  const start = pointOnOrBefore(points, entryAtIso);
  const end = pointOnOrBefore(points, exitAtIso);
  if (!start || !end || !(start.value > 0)) return null;
  return {
    startDate: start.date,
    endDate: end.date,
    startValue: start.value,
    endValue: end.value,
    returnPct: Math.round((end.value / start.value - 1) * 1000000) / 10000,
  };
}

/** Trade return minus benchmark return, in percent. Null when either side is null. */
export function excessReturnPct(tradeReturnPct, benchmarkReturnPct) {
  if (tradeReturnPct == null || benchmarkReturnPct == null) return null;
  const trade = Number(tradeReturnPct);
  const bench = Number(benchmarkReturnPct);
  if (!Number.isFinite(trade) || !Number.isFinite(bench)) return null;
  return trade - bench;
}

/**
 * Close attribution. Global excess uses the USD trade return. Home excess uses
 * the native price return. Unverified P&L leaves both null.
 */
function positivePrice(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function buildCloseAttribution(input = {}) {
  const verified = input.realizedPnlUsd != null && Number.isFinite(Number(input.realizedPnlUsd));
  const cost = Number(input.costBasisUsd);
  const tradeReturnPctUsd =
    verified && Number.isFinite(cost) && cost > 0
      ? (Number(input.realizedPnlUsd) / cost) * 100
      : null;
  // `Number(null)` is 0: a close with no exit price must not read as a total loss.
  const entry = positivePrice(input.entryPrice);
  const exit = positivePrice(input.exitPrice);
  const tradeReturnPctNative =
    entry != null && exit != null ? Math.round((exit / entry - 1) * 1000000) / 10000 : null;
  if (!verified) {
    return {
      entryAt: input.entryAt || null,
      exitAt: input.exitAt || null,
      tradeReturnPctUsd: null,
      tradeReturnPctNative,
      benchmarks: { global: null, home: null },
      reason: "pnl_unverified",
    };
  }
  const global = benchmarkWindowReturn(input.globalPoints, input.entryAt, input.exitAt);
  const home = benchmarkWindowReturn(input.homePoints, input.entryAt, input.exitAt);
  return {
    entryAt: input.entryAt || null,
    exitAt: input.exitAt || null,
    holdingDays: input.holdingDays ?? null,
    tradeReturnPctUsd,
    tradeReturnPctNative,
    returnBasis: tradeReturnPctUsd != null ? "usd" : null,
    benchmarks: {
      global: global
        ? {
            symbol: input.globalSymbol || null,
            returnPct: global.returnPct,
            excessReturnPct: excessReturnPct(tradeReturnPctUsd, global.returnPct),
          }
        : null,
      home: home
        ? {
            symbol: input.homeSymbol || null,
            returnPct: home.returnPct,
            excessReturnPct: excessReturnPct(tradeReturnPctNative, home.returnPct),
          }
        : null,
    },
    entrySnapshot: input.entrySnapshot || null,
    exitReasonCodes: Array.isArray(input.exitReasonCodes) ? input.exitReasonCodes : [],
    reason: global || home ? null : input.missingReason || "index_history_gap",
  };
}
