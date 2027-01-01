/**
 * Shadow pick score: a weighted sum of sector and industry percentile ranks, fitted by the
 * percentile backtest (apps/app-stocks-cron/scripts/backtest, first run 2027-01-01) on 2022-2023
 * month-ends against 6-month returns over each stock's exchange median. Recorded only: no agent
 * decision, gate, rank or size reads it until live months confirm the backtest.
 *
 * Ranks are 0-1 with 1 = the highest raw value, computed among liquid main listings
 * (20-day dollar volume at least PICK_SCORE_MIN_ADV_USD) in the same sector or industry.
 * A negative weight means a high value came before weaker returns.
 */

export const PICK_SCORE_VERSION = 'backtest-2027-01-v1';

/** The backtest's universe: 20-day average dollar volume at least this (USD). */
export const PICK_SCORE_MIN_ADV_USD = 1_000_000;

/** Share of the total weight that must have a rank, or the score is null. */
export const PICK_SCORE_MIN_COVERAGE = 0.6;

export const PICK_SCORE_SIGNALS = Object.freeze([
  { level: 'industry', path: 'DividendYield3M', weight: 0.1364 },
  { level: 'industry', path: 'DividendGrowth5Y', weight: 0.088 },
  { level: 'sector', path: 'valuationDCF.upsidePct', weight: 0.0774 },
  { level: 'industry', path: 'DividendGrowth10Y', weight: 0.0739 },
  { level: 'industry', path: 'CapexToSalesCurrent', weight: -0.0601 },
  { level: 'industry', path: 'RoeCashGapCurrent', weight: -0.0589 },
  { level: 'industry', path: 'FCFConversionCurrent', weight: 0.0478 },
  { level: 'industry', path: 'EBITDAGrowth6M', weight: 0.042 },
  { level: 'industry', path: 'CfoToNetIncomeCurrent', weight: 0.0342 },
  { level: 'industry', path: 'AccrualGapToSalesCurrent', weight: -0.0323 },
  { level: 'industry', path: 'NetDebtChange2Y', weight: -0.0286 },
  { level: 'industry', path: 'DividendGrowth1Y', weight: 0.0236 },
].map(Object.freeze));

/** Metric paths the pick score ranks, per level. */
export function pickScoreRankPaths() {
  const out = { sector: [], industry: [] };
  for (const { level, path } of PICK_SCORE_SIGNALS) out[level].push(path);
  return out;
}

function rankOf(value) {
  const n = typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

/**
 * Weighted mean of (rank - 0.5) over the entries that have a rank, or null when those carry
 * under `minCoverage` of the total absolute weight.
 *
 * @param {Array<{ weight: number, rank: number|null|undefined }>} entries
 * @param {{ minCoverage?: number }} [options]
 * @returns {{ score: number|null, coverage: number }}
 */
export function weightedRankScore(entries, { minCoverage = PICK_SCORE_MIN_COVERAGE } = {}) {
  let sum = 0;
  let used = 0;
  let total = 0;
  for (const { weight, rank } of entries || []) {
    total += Math.abs(weight);
    const r = rankOf(rank);
    if (r == null) continue;
    sum += weight * (r - 0.5);
    used += Math.abs(weight);
  }
  const coverage = total > 0 ? used / total : 0;
  const score = used > 0 && used >= minCoverage * total ? sum / used : null;
  return { score, coverage };
}

/**
 * @param {{ sector?: Record<string, number>, industry?: Record<string, number> }} ranks
 *   path -> rank per level
 * @returns {{ score: number|null, coverage: number, version: string }}
 */
export function computePickScore(ranks) {
  const entries = PICK_SCORE_SIGNALS.map(({ level, path, weight }) => ({
    weight,
    rank: ranks?.[level]?.[path],
  }));
  const { score, coverage } = weightedRankScore(entries);
  return {
    score: score == null ? null : Math.round(score * 1e6) / 1e6,
    coverage: Math.round(coverage * 1e4) / 1e4,
    version: PICK_SCORE_VERSION,
  };
}
