import { invertPercentileWhenLowerIsBetter } from "@buydy/iso-business-types";
import { opportunityConviction } from "@buydy/se-agent-gateway";
import { peerRankHigherIsBetter } from "../journal/slate/metricMeta.js";
import { finiteReading } from "../shared/numbers.js";

/** A gap under this is an even round. Exactly this gap is a win for the higher percentile. */
export const EVEN_ROUND_GAP = 0.15;

/** All-even duel. The sum of counted percentile gaps must reach this to take the seat. */
export const CUMULATIVE_TIE_GAP = 0.45;

/** Shared peer rounds required before a challenger can displace a seated name. */
export const MIN_SHARED_ROUNDS = 12;

/** Stored raw tie-break when the peer rounds are level. Null on either side skips the metric. */
const FUNDAMENTAL_TIE_BREAKS = Object.freeze([
  { id: "FCFYieldCurrent", higher: true },
  { id: "InterestCoverageCurrent", higher: true },
  { id: "NetDebtToEBITDACurrent", higher: false },
]);

export const DUEL_METRICS = Object.freeze([
  "ValuationDCF_Upside",
  "ValuationLynch_Upside",
  "EvToEbitdaCurrent",
  "NetDebtToEBITDACurrent",
  "DebtToEquityCurrent",
  "PriceToEarningsCurrent",
]);

/** Stored etfDuelVector order. Each value is already a favorable label percentile. */
export const ETF_DUEL_LABELS = Object.freeze([
  "DistFrom52wHigh",
  "PriceChange1W",
  "SORTINO_RATIO",
  "JENSENS_ALPHA",
  "NET_EXPENSE_RATIO",
  "TRAILING_TTM_DISTRIBUTION_YIELD",
]);

function percentile(row, id, level) {
  const signed = finiteReading(row?.signs?.[`${level}:${id}`]);
  if (signed != null) return signed;
  const nested = finiteReading(row?.percentiles?.[level]?.[id]);
  if (nested != null) return nested;
  return finiteReading(row?.metrics?.percentiles?.[level]?.[id]);
}

const PEER_LEVELS = Object.freeze(["universe", "sector", "industry"]);

/** Core duel ids first, then every other metric that has a stored peer percentile. */
function duelMetricIds(candidate, weakest) {
  const ids = new Set(DUEL_METRICS);
  for (const row of [candidate, weakest]) {
    const signs = row?.signs && typeof row.signs === "object" ? row.signs : {};
    for (const key of Object.keys(signs)) {
      const match = /^(?:universe|sector|industry):([A-Za-z][A-Za-z0-9_]*)$/.exec(key);
      if (match) ids.add(match[1]);
    }
    for (const level of PEER_LEVELS) {
      const bag = row?.percentiles?.[level] || row?.metrics?.percentiles?.[level];
      if (!bag || typeof bag !== "object") continue;
      for (const id of Object.keys(bag)) {
        if (/^[A-Za-z][A-Za-z0-9_]*$/.test(id)) ids.add(id);
      }
    }
  }
  return [...ids].sort((a, b) => {
    const ai = DUEL_METRICS.indexOf(a);
    const bi = DUEL_METRICS.indexOf(b);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return a.localeCompare(b);
  });
}

/**
 * Stored rank turned so 1 is the better end: a lower-is-better metric (debt, P/E, cost,
 * gap to the period low) is flipped. Null for a rank with no known direction, which is
 * then not a round.
 */
function favorableRank(metric, stored) {
  const higher = peerRankHigherIsBetter(metric);
  return higher == null ? null : invertPercentileWhenLowerIsBetter(stored, !higher);
}

function pushPercentileRound(breakdown, counts, metric, level, candidatePct, boardPct) {
  const delta = candidatePct - boardPct;
  let result = "EVEN_ROUND";
  if (Math.abs(delta) >= EVEN_ROUND_GAP) {
    if (candidatePct > boardPct) {
      result = "win";
      counts.wins += 1;
    } else {
      result = "loss";
      counts.losses += 1;
    }
  }
  breakdown.push({ metric, level, candidatePct, boardPct, delta, result });
}

function finishCountedDuel(base, metricBreakdown, wins, losses) {
  const cumulativeGap =
    Math.round(metricBreakdown.reduce((sum, row) => sum + row.delta, 0) * 10000) / 10000;
  const tieBreakWon = wins === 0 && losses === 0 && cumulativeGap >= CUMULATIVE_TIE_GAP;
  return {
    ...base,
    wins,
    losses,
    evenRounds: metricBreakdown.length - wins - losses,
    netScore: wins - losses,
    cumulativeGap,
    tieBreakWon,
    metricBreakdown,
  };
}

function sameIndustry(candidate, weakest) {
  const left = String(candidate?.industry || "").trim();
  const right = String(weakest?.industry || "").trim();
  return Boolean(left && right && left === right);
}

function rawReading(row, id) {
  return finiteReading(row?.signs?.[id]);
}

/**
 * When the peer rounds are level, the first stored raw fundamental that both names
 * have decides. A missing side is skipped. No decisive pair leaves the tie unresolved.
 */
function fundamentalTieBreak(candidate, weakest) {
  for (const rule of FUNDAMENTAL_TIE_BREAKS) {
    const left = rawReading(candidate, rule.id);
    const right = rawReading(weakest, rule.id);
    if (left == null || right == null || left === right) continue;
    const challengerWins = rule.higher ? left > right : left < right;
    return { metric: rule.id, challengerWins };
  }
  return null;
}

/**
 * One peer round per metric: the industry percentile when both names share that
 * industry, otherwise the sector percentile. A missing percentile is not a round.
 * Fewer than {@link MIN_SHARED_ROUNDS} shared rounds cannot displace. A level
 * duel breaks on FCF yield, then interest coverage, then net debt / EBITDA.
 *
 * @param {object} candidate
 * @param {object} weakest
 */
export function buildDuelSummary(candidate, weakest, options = {}) {
  const industry = sameIndustry(candidate, weakest);
  const metricBreakdown = [];
  const counts = { wins: 0, losses: 0 };

  for (const metric of duelMetricIds(candidate, weakest)) {
    const industryReady =
      industry &&
      percentile(candidate, metric, "industry") != null &&
      percentile(weakest, metric, "industry") != null;
    const level = industryReady ? "industry" : "sector";
    const candidatePct = favorableRank(metric, percentile(candidate, metric, level));
    const boardPct = favorableRank(metric, percentile(weakest, metric, level));
    if (candidatePct == null || boardPct == null) continue;
    pushPercentileRound(metricBreakdown, counts, metric, level, candidatePct, boardPct);
  }

  const counted = finishCountedDuel(
    { weakestSeatSymbol: weakest?.symbol || null },
    metricBreakdown,
    counts.wins,
    counts.losses
  );
  const sharedRounds = metricBreakdown.length;
  const floor = Number(options.minSharedRounds);
  const minShared = Number.isFinite(floor) && floor > 0 ? floor : MIN_SHARED_ROUNDS;
  const level = counts.wins === counts.losses;
  const tie = level && sharedRounds >= minShared ? fundamentalTieBreak(candidate, weakest) : null;
  const enough = sharedRounds >= minShared;
  const netScore = enough && !level ? counts.wins - counts.losses : 0;
  const tieBreakWon = Boolean(tie?.challengerWins);
  let displacement = "PERCENTILE_DUEL";
  if (!enough) displacement = "INSUFFICIENT_SHARED_ROUNDS";
  else if (level && !tie) displacement = "TIE_UNRESOLVED";
  else if (tie) {
    displacement = tie.challengerWins ? `TIEBREAK_${tie.metric}` : `TIEBREAK_${tie.metric}_LOST`;
  }
  return {
    ...counted,
    netScore,
    tieBreakWon,
    tieBreakMetric: tie?.metric || null,
    sharedRounds,
    displacement,
  };
}

/**
 * Opponent for a full board: the weakest seat. Market hours do not pick it, so a closed
 * seat is never singled out just because its exchange is asleep.
 *
 * @param {object} candidate
 * @param {object[]} seats
 */
export function selectDuelOpponent(candidate, seats) {
  const pool = (Array.isArray(seats) ? seats : []).filter(
    (row) => row?.symbol && row.symbol !== candidate?.symbol
  );
  if (!pool.length) return null;
  return [...pool].sort((a, b) => {
    const conv = opportunityConviction(a) - opportunityConviction(b);
    if (conv !== 0) return conv;
    const left = finiteReading(a?.upsidePct ?? a?.signs?.ValuationDCF_Upside);
    const right = finiteReading(b?.upsidePct ?? b?.signs?.ValuationDCF_Upside);
    return (left ?? Number.NEGATIVE_INFINITY) - (right ?? Number.NEGATIVE_INFINITY);
  })[0];
}

function labelOf(row) {
  return String(row?.etfLabel || row?.labelId || "").trim();
}

/**
 * Same-label ETF vector duel. A different label is not an opponent.
 * Stock DCF percentiles are not read.
 *
 * @param {object} candidate
 * @param {object} weakest
 */
export function buildEtfLabelDuel(candidate, weakest) {
  const candidateLabel = labelOf(candidate);
  const boardLabel = labelOf(weakest);
  if (!candidateLabel || candidateLabel !== boardLabel) {
    return {
      weakestSeatSymbol: null,
      sameLabel: false,
      wins: 0,
      losses: 0,
      evenRounds: 0,
      netScore: 0,
      cumulativeGap: 0,
      tieBreakWon: false,
      metricBreakdown: [],
    };
  }
  const left = Array.isArray(candidate?.etfDuelVector) ? candidate.etfDuelVector : [];
  const right = Array.isArray(weakest?.etfDuelVector) ? weakest.etfDuelVector : [];
  const metricBreakdown = [];
  let wins = 0;
  let losses = 0;
  ETF_DUEL_LABELS.forEach((metric, index) => {
    const candidatePct = finiteReading(left[index]);
    const boardPct = finiteReading(right[index]);
    if (candidatePct == null || boardPct == null) return;
    const delta = candidatePct - boardPct;
    let result = "EVEN_ROUND";
    if (Math.abs(delta) >= EVEN_ROUND_GAP) {
      if (candidatePct > boardPct) {
        result = "win";
        wins += 1;
      } else {
        result = "loss";
        losses += 1;
      }
    }
    metricBreakdown.push({ metric, candidatePct, boardPct, delta, result });
  });
  return finishCountedDuel(
    { weakestSeatSymbol: weakest?.symbol || null, sameLabel: true },
    metricBreakdown,
    wins,
    losses
  );
}
