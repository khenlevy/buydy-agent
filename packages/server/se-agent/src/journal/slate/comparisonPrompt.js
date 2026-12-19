import { finiteReading } from "../../shared/numbers.js";
import { caseToOpportunity } from "./caseOpportunity.js";
import { compareShared, SIGNIFICANT_PERCENTILE } from "./compareShared.js";
import { weakestOf } from "./rankPool.js";
import { reasonFor } from "./seatReason.js";
import { normalizeRow } from "./slateRows.js";

function missingPercentileStep(candidate, key, id) {
  const groupBy = key.startsWith("industry:") ? "industry" : "sector";
  const groupName = groupBy === "industry" ? candidate.industry : candidate.sector;
  if (!groupName) return null;
  return `Stored ${id} has no ${groupBy} percentile yet. Call get_metric_peer_evidence once, metric ${id}, groupBy ${groupBy}, groupName ${groupName}, symbol ${candidate.symbol}.`;
}

function missingRawStep(candidate, id) {
  if (!candidate.sector) {
    return `describe_metric for ${id}. If this company has no stored value, that round stays missing. A saved view does not create the number.`;
  }
  return `Missing stored ${id} on ${candidate.symbol}. Call describe_metric for ${id}, then screen_stocks_heatmap with metrics ["${id}"], groupBy "sector", groupName "${candidate.sector}", onlyComplete false, and no viewId. Do not open another name. If ${candidate.symbol} is absent, the value is not stored and that round stays missing. create_view only to rerun this same filter. A view does not create the metric.`;
}

/** The first tool step that could fill a missing peer round, or "". */
function comparisonInquiry(candidate, peer) {
  const keys = new Set([...Object.keys(candidate.signs || {}), ...Object.keys(peer.signs || {})]);
  for (const key of keys) {
    if (!key.startsWith("sector:") && !key.startsWith("industry:")) continue;
    const id = key.slice(key.indexOf(":") + 1);
    const mine = finiteReading(candidate.signs[key]);
    const theirs = finiteReading(peer.signs[key]);
    const raw = finiteReading(candidate.signs[id]);
    if (raw != null && mine == null) {
      const step = missingPercentileStep(candidate, key, id);
      if (step) return step;
      continue;
    }
    if (mine == null && theirs != null && raw == null) return missingRawStep(candidate, id);
  }
  return "";
}

/**
 * One seated name, after this company is understood.
 * The sentence is the comparison the close should use.
 */
export function comparisonPrompt(caseDoc, board = []) {
  const fromCase = caseToOpportunity({ ...caseDoc, status: "OPEN" });
  if (!fromCase || !Object.keys(fromCase.signs || {}).length) return "";
  const candidate = normalizeRow(fromCase, new Date().toISOString());
  if (!candidate) return "";
  const peers = (Array.isArray(board) ? board : [])
    .map((row) => normalizeRow(row, new Date().toISOString()))
    .filter((row) => row && row.type === candidate.type && row.symbol !== candidate.symbol);
  const peer = weakestOf(peers);
  if (!peer) return "";
  const comparison = compareShared(candidate, peer);
  return [
    `Compare with ${peer.symbol} one metric at a time. ${reasonFor(comparison, candidate, peer)}`,
    "One step is one metric and its reason. Do not close on the first metric. The seat is the result after the last round.",
    `A percentile gap under ${SIGNIFICANT_PERCENTILE} is an even round.`,
    comparisonInquiry(candidate, peer),
  ]
    .filter(Boolean)
    .join(" ");
}
