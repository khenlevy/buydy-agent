import {
  briefingGapPhrases,
  etfBriefingGapPhrases,
  isBriefingSignKey,
} from "../../research/researchCase.js";
import { finiteReading } from "../../shared/numbers.js";
import { resolveMetricMeta } from "./metricMeta.js";
import { isStockSignKey } from "./slateSignIds.js";
import { groupsDiffer, isPeerSignKey } from "./slateRows.js";

/** A peer percentile gap under this is an even round. */
export const SIGNIFICANT_PERCENTILE = 0.15;

const ROUND_RESULTS = new Set(["won", "lost", "tie"]);

/** A counted round: won, lost, or tie. */
export function isRound(row) {
  return ROUND_RESULTS.has(row.result);
}

function gapRow(metric, result, otherSymbol) {
  return {
    metric,
    value: null,
    other: null,
    otherSymbol: otherSymbol || null,
    direction: null,
    result,
  };
}

function gapPhrasesFor(row) {
  if (row?.type === "etf") return etfBriefingGapPhrases(row?.signs || {});
  return briefingGapPhrases(row?.signs || {}, {
    dcfNotApplicable: row?.dcfQuality === "N/A",
  });
}

function splitGaps(candidate, incumbent) {
  const here = gapPhrasesFor(candidate);
  const there = new Set(gapPhrasesFor(incumbent));
  return {
    here: here.filter((phrase) => !there.has(phrase)),
    other: [...there].filter((phrase) => !here.includes(phrase)),
    both: here.filter((phrase) => there.has(phrase)),
  };
}

/** Briefing gaps of one name with no opponent. */
export function selfGapRows(row) {
  return gapPhrasesFor(row).map((metric) => gapRow(metric, "missing_here", null));
}

function missingResult(mine, theirs) {
  if (mine == null && theirs != null) return "missing_here";
  if (theirs == null && mine != null) return "missing_other";
  return "not_shared";
}

/** Outcome of a round where both readings are stored and the catalog knows the metric. */
function roundResult({ mine, theirs, info, peer, crossGroup }) {
  // A peer rank with no known direction is not a round (see MIXED_DIRECTION_RANK_IDS).
  if (peer && info.higher == null) return "not_scored";
  if (mine === theirs || info.higher == null) return "tie";
  if (crossGroup && !peer) return "not_scored";
  if (peer && Math.abs(mine - theirs) < SIGNIFICANT_PERCENTILE) return "tie";
  const won = info.higher ? mine > theirs : mine < theirs;
  return won ? "won" : "lost";
}

/**
 * One metric id compared. Returns null to skip, or `{ bucket: "scored"|"gaps", row }`.
 */
function compareMetric(id, candidate, incumbent, pair) {
  const info = resolveMetricMeta(id);
  const name = info?.name || id;
  const mine = finiteReading(candidate.signs[id]);
  const theirs = finiteReading(incumbent.signs?.[id]);
  const peer = isPeerSignKey(id);
  const direction = info?.higher == null ? null : info.higher ? "higher" : "lower";
  const otherSymbol = incumbent.symbol;
  if (pair.otherLabel && id.startsWith("label:")) {
    const metric = `${name} (${candidate.etfLabel} vs ${incumbent.etfLabel})`;
    const row = {
      metric,
      value: mine,
      other: theirs,
      otherSymbol,
      direction,
      result: "not_shared",
    };
    return { bucket: "gaps", row };
  }
  if ((mine == null || theirs == null) && isBriefingSignKey(id)) return null;
  // A one-sided reading outside the kept stock ids may only be the other row's cap, not a gap.
  if ((mine == null || theirs == null) && pair.stocks && !isStockSignKey(id)) return null;
  if (mine == null || theirs == null || !info) {
    const result = missingResult(mine, theirs);
    const row = {
      metric: name,
      metricId: id,
      value: mine,
      other: theirs,
      otherSymbol,
      direction,
      peer,
      result,
    };
    return { bucket: result === "not_shared" ? "scored" : "gaps", row };
  }
  const result = roundResult({
    mine,
    theirs,
    info,
    peer,
    crossGroup: pair.crossGroup,
  });
  const row = {
    metric: name,
    value: mine,
    other: theirs,
    otherSymbol,
    direction: info.higher == null ? null : direction,
    peer: result === "not_scored" ? false : peer,
    result,
  };
  return { bucket: "scored", row };
}

/**
 * Metric-by-metric comparison of a candidate with one seated name.
 * Raw levels are not scored across groups; a small peer percentile gap is a tie.
 * @returns {{ score: number, compared: Array<object> }}
 */
export function compareShared(candidate, incumbent) {
  const scored = [];
  const gaps = [];
  let score = 0;
  const pair = {
    otherLabel:
      candidate.type === "etf" &&
      incumbent.type === "etf" &&
      candidate.etfLabel &&
      incumbent.etfLabel &&
      candidate.etfLabel !== incumbent.etfLabel,
    crossGroup: groupsDiffer(candidate, incumbent),
    stocks: candidate.type !== "etf" && incumbent.type !== "etf",
  };
  const keys = [
    ...new Set([...Object.keys(candidate.signs), ...Object.keys(incumbent.signs || {})]),
  ].sort();
  for (const id of keys) {
    const step = compareMetric(id, candidate, incumbent, pair);
    if (!step) continue;
    (step.bucket === "scored" ? scored : gaps).push(step.row);
    if (step.row.result === "won") score += 1;
    if (step.row.result === "lost") score -= 1;
  }
  const split = splitGaps(candidate, incumbent);
  for (const metric of split.here) gaps.push(gapRow(metric, "missing_here", incumbent.symbol));
  for (const metric of split.other) gaps.push(gapRow(metric, "missing_other", incumbent.symbol));
  for (const metric of split.both) gaps.push(gapRow(metric, "missing_both", incumbent.symbol));
  return { score, compared: [...scored, ...gaps] };
}

/** Counted rounds (won, lost, tie) in a comparison. */
export function sharedCount(comparison) {
  return comparison.compared.filter(isRound).length;
}
