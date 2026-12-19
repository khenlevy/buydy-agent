import { reportResume } from "../agent/passReporter.js";
import { buildDuelSummary, buildEtfLabelDuel } from "../decisions/boardDuel.js";
import { caseToOpportunity, seatLimit, weakestOf } from "../journal/opportunitySlate.js";
import { formatCaseReceipt, formatCloseLine, isEtfFindings } from "./researchCase.js";
import { researchStep } from "./researchStep.js";

/**
 * The text the model reads for one research pass, plus the two flags the
 * cycle still needs: whether the screen expired, and which tools were shown.
 * Seat names are not repeated here. The cycle prefix owns that line.
 *
 * @param {object|null} begun
 * @param {object[]} [board]
 * @param {Date} [now]
 */
function duelText(duel, rounds) {
  return `BOARD DUEL vs ${duel.weakestSeatSymbol}: wins ${duel.wins}, losses ${duel.losses}, even ${duel.evenRounds}, net ${duel.netScore}.${rounds ? ` ${rounds}` : ""}`;
}

/** The same opponent the slate duel uses, so the model reads the duel code will run. */
function duelSummary(caseDoc, board, now, seats) {
  if (!caseDoc?.symbol) return "";
  const findings = caseDoc.findings || {};
  if (researchStep(caseDoc, now).step !== "close") return "";
  const candidate = caseToOpportunity({ ...caseDoc, status: "OPEN" });
  if (!candidate) return "";
  if (isEtfFindings(findings)) {
    const etfSeats = (Array.isArray(board) ? board : []).filter(
      (row) => row?.type === "etf" && row.symbol && row.symbol !== caseDoc.symbol
    );
    if (etfSeats.length < seatLimit("etf", seats)) return "";
    const peers = etfSeats.filter((row) => row.etfLabel === candidate.etfLabel);
    const weakest = weakestOf(peers);
    if (!weakest) return "";
    const duel = buildEtfLabelDuel(candidate, weakest);
    if (!duel.sameLabel) return "";
    const rounds = duel.metricBreakdown
      .map((row) => `${row.metric} ${row.result} ${row.candidatePct} vs ${row.boardPct}`)
      .join("; ");
    return duelText(duel, rounds);
  }
  const filingsRead =
    Boolean(findings.filingNumbers) ||
    (Array.isArray(caseDoc.completedOperations) &&
      caseDoc.completedOperations.includes("filing_review"));
  if (!filingsRead) return "";
  const peers = (Array.isArray(board) ? board : []).filter(
    (row) => row && row.type !== "etf" && row.symbol && row.symbol !== caseDoc.symbol
  );
  if (peers.length < seatLimit("stock", seats)) return "";
  const weakest = weakestOf(peers);
  if (!weakest) return "";
  const duel = buildDuelSummary(candidate, weakest);
  const rounds = duel.metricBreakdown
    .map((row) => `${row.metric} ${row.result} ${row.candidatePct} vs ${row.boardPct}`)
    .join("; ");
  return duelText(duel, rounds);
}

export function formatResearchPass(begun, board = [], now = new Date(), seats = null) {
  const parts = [];
  if (begun?.closed) {
    const line = formatCloseLine(begun.closed);
    if (line) parts.push(line);
  }
  if (begun?.case) {
    const receipt = formatCaseReceipt(begun.case, now);
    if (receipt) parts.push(receipt);
  }
  const comparison = begun?.case ? duelSummary(begun.case, board, now, seats) : "";
  if (!begun?.case && begun?.suggestion) {
    parts.push(
      `No case is open. ${begun.suggestion} is next in the listed order. Research that name. A buy waits until its market is open.`
    );
  }
  if (begun?.resume) {
    const resume = reportResume(begun.checkpoint);
    if (resume) parts.push(resume);
  }
  return {
    text: parts.length ? `${parts.join("\n\n")}\n\n` : "",
    comparison,
    caseOpen: Boolean(begun?.case),
    screenExpired: Boolean(begun && !begun.case && !begun.resume && !begun.suggestion),
    resumeFingerprints: begun?.resume ? begun.checkpoint?.shownFingerprints || [] : [],
  };
}
