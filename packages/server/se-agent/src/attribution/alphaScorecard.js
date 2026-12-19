import { finiteReading } from "../shared/numbers.js";

const MIN_TERCILE = 20;

function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

function bucket(trades, key) {
  const groups = new Map();
  for (const trade of trades) {
    const id = trade?.[key] || "unknown";
    const row = groups.get(id) || { n: 0, sumExcessPct: 0 };
    const excess = finiteReading(trade?.excessReturnPct);
    if (excess == null) continue;
    row.n += 1;
    row.sumExcessPct += excess;
    groups.set(id, row);
  }
  const out = {};
  for (const [id, row] of groups) {
    out[id] = {
      n: row.n,
      sumExcessPct: row.sumExcessPct,
      meanExcessPct: row.n ? row.sumExcessPct / row.n : null,
    };
  }
  return out;
}

function tercile(trades, metric) {
  const rows = trades
    .map((trade) => ({
      value: finiteReading(trade?.readings?.[metric]),
      excess: finiteReading(trade?.excessReturnPct),
    }))
    .filter((row) => row.value != null && row.excess != null)
    .sort((a, b) => a.value - b.value);
  if (rows.length < MIN_TERCILE) return { metric, insufficient: true, n: rows.length, bands: [] };
  const size = Math.floor(rows.length / 3);
  const bands = [rows.slice(0, size), rows.slice(size, size * 2), rows.slice(size * 2)];
  return {
    metric,
    insufficient: false,
    n: rows.length,
    bands: bands.map((band) => ({
      n: band.length,
      meanExcessPct: mean(band.map((row) => row.excess)),
    })),
  };
}

/**
 * Excess-return scorecard. A trade with no measured excess return is left out, not read as 0.
 * A metric tercile with fewer than 20 closes is insufficient.
 *
 * @param {Array<object>} trades
 * @param {string[]} [metrics]
 */
export function alphaScorecard(trades = [], metrics = []) {
  const scored = (trades || []).filter((row) => finiteReading(row?.excessReturnPct) != null);
  const excesses = scored.map((row) => Number(row.excessReturnPct));
  const wins = excesses.filter((n) => n > 0).length;
  const holding = scored.map((row) => finiteReading(row.holdingDays)).filter((n) => n != null);
  const shadow = { blocked: [], passed: [] };
  for (const trade of scored) {
    const verdict = trade?.verdicts?.quality || trade?.shadow;
    if (verdict === "FAIL" || verdict === "blocked")
      shadow.blocked.push(Number(trade.excessReturnPct));
    if (verdict === "PASS" || verdict === "passed")
      shadow.passed.push(Number(trade.excessReturnPct));
  }
  return {
    n: scored.length,
    meanExcessPct: mean(excesses),
    hitRate: scored.length ? wins / scored.length : null,
    meanHoldingDays: mean(holding),
    byArchetype: bucket(scored, "archetype"),
    byExitReason: bucket(scored, "exitReason"),
    terciles: metrics.map((metric) => tercile(scored, metric)),
    shadow: {
      blocked: { n: shadow.blocked.length, meanExcessPct: mean(shadow.blocked) },
      passed: { n: shadow.passed.length, meanExcessPct: mean(shadow.passed) },
    },
  };
}
