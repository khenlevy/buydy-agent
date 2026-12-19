import { finiteReading } from "../../shared/numbers.js";
import { compareShared, isRound, SIGNIFICANT_PERCENTILE } from "./compareShared.js";
import { formatOpportunityThesis } from "./opportunityThesis.js";
import { groupLabel, groupsDiffer } from "./slateRows.js";

const OPEN_SPOT = "Filled an open spot.";

function isDecisive(row) {
  return row.result === "won" || row.result === "lost";
}

/** Peer decisive rounds, peer ties, raw decisive rounds, raw ties; then by metric name. */
function roundRank(row) {
  if (row.peer && isDecisive(row)) return 0;
  if (row.peer && row.result === "tie") return 1;
  if (isDecisive(row)) return 2;
  return 3;
}

function roundRows(compared) {
  return (compared || [])
    .filter(isRound)
    .sort(
      (a, b) => roundRank(a) - roundRank(b) || String(a.metric).localeCompare(String(b.metric))
    );
}

function fmtRoundVal(val) {
  const n = finiteReading(val);
  if (n == null) return String(val);
  if (Math.abs(n) >= 1000) return String(Math.round(n * 100) / 100);
  return String(Number(n.toFixed(4)));
}

const ROUND_OUTCOME = Object.freeze({ won: "ahead", lost: "behind" });

function roundSentence(row, index) {
  const left = fmtRoundVal(row.value);
  const right = fmtRoundVal(row.other);
  if (row.result === "tie" && row.peer) {
    return `${index}. ${row.metric}: ${left} vs ${right}. The gap is under ${SIGNIFICANT_PERCENTILE}, so this round is even.`;
  }
  const outcome = ROUND_OUTCOME[row.result] || "even";
  const direction = row.direction ? `${row.direction} is better. ` : "";
  return `${index}. ${row.metric}: ${left} vs ${right}. ${direction}This round is ${outcome}.`;
}

function metricsWith(compared, result) {
  return (compared || []).filter((row) => row.result === result);
}

/** "Missing here / on X / on both" sentence for the gap rows of a comparison. */
export function gapClause(compared) {
  const here = metricsWith(compared, "missing_here").map((row) => row.metric);
  const otherRows = metricsWith(compared, "missing_other");
  const both = metricsWith(compared, "missing_both").map((row) => row.metric);
  const bits = [];
  if (here.length) bits.push(`Missing here: ${here.join("; ")}.`);
  if (otherRows.length) {
    const symbol = otherRows.find((row) => row.otherSymbol)?.otherSymbol || "the other name";
    bits.push(`Missing on ${symbol}: ${otherRows.map((row) => row.metric).join("; ")}.`);
  }
  if (both.length) bits.push(`Missing on both: ${both.join("; ")}.`);
  return bits.join(" ");
}

function joinSentences(parts) {
  return parts.filter(Boolean).join(" ");
}

/** Reason for a name seated into a free spot. */
export function openSpotReason(comparison, candidate) {
  return joinSentences([
    formatOpportunityThesis(candidate),
    OPEN_SPOT,
    gapClause(comparison.compared),
  ]);
}

function scoreText(score) {
  if (score > 0) return `ahead by ${score}`;
  if (score < 0) return `behind by ${Math.abs(score)}`;
  return "even";
}

/**
 * Round-by-round reason for a comparison of `candidate` with seated `other`.
 * Without `other` this is the open-spot reason.
 */
export function reasonFor(comparison, candidate, other) {
  if (!other) return openSpotReason(comparison, candidate);
  const thesis = formatOpportunityThesis(candidate);
  const gaps = gapClause(comparison.compared);
  const groups = `${candidate?.symbol || "This name"} is ${groupLabel(candidate)}. ${other.symbol} is ${groupLabel(other)}.`;
  const cross = groupsDiffer(candidate, other);
  const crossLine = cross
    ? "Raw levels were not used because the groups differ. Each round is a peer percentile."
    : "";
  const rounds = roundRows(comparison.compared);
  if (!rounds.length) {
    const empty = cross
      ? `Compared with ${other.symbol}. No sector or industry percentile differed enough to take the seat.`
      : `No shared readings with ${other.symbol}, so it did not replace that name.`;
    return joinSentences([thesis, groups, empty, crossLine, gaps]);
  }
  const steps = rounds.map((row, index) => roundSentence(row, index + 1));
  const summary = `After ${rounds.length} rounds with ${other.symbol}, ${scoreText(comparison.score)}.`;
  return joinSentences([thesis, groups, crossLine, ...steps, summary, gaps]);
}

/**
 * Recompute the missing-reading rows of a seat against the peer it was compared with,
 * now that the final board is known. When that peer has left the board its gap rows are
 * dropped, since they describe readings from that older comparison. A seat that names no
 * peer is unchanged.
 */
export function refreshGaps(row, peers) {
  const scored = (row.compared || []).filter(
    (item) => isRound(item) || item.result === "not_shared"
  );
  const named = (row.compared || []).find((item) => item.otherSymbol)?.otherSymbol;
  if (!named) return row;
  const peer = peers.find((item) => item.symbol === named && item.symbol !== row.symbol);
  const missing = peer
    ? compareShared(row, peer).compared.filter((item) =>
        String(item.result || "").startsWith("missing_")
      )
    : [];
  const lead = String(row.reason || "")
    .split(/Missing (here|on )/)[0]
    .trim();
  return {
    ...row,
    reason: joinSentences([lead || OPEN_SPOT, gapClause(missing)]),
    compared: [...scored, ...missing],
  };
}
