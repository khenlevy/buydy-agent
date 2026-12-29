import { finiteReading } from "../../../shared/numbers.js";
import { isScreenTool } from "../toolKinds.js";
import { evidenceFromDeepDive } from "./deepDiveEvidence.js";
import { evidenceFromEtfHeatmap } from "./etfEvidence.js";
import { evidenceFromFilings } from "./filingEvidence.js";
import { evidenceFromScreen } from "./screenEvidence.js";

const TRANSIENT_ERROR = /timeout|ECONN|aborted|429|502|503|504|fetch failed|api_unavailable/i;

function evidenceFromError(tool, error) {
  const transient = TRANSIENT_ERROR.test(String(error));
  return {
    state: transient ? "FAILED_TRANSIENT" : "ERROR",
    summary: String(error).slice(0, 240),
    retryAllowed: transient,
    operation: tool,
  };
}

function evidenceFromPeer(result) {
  const target = result?.targetCompany;
  const group = result?.group || {};
  const rank = finiteReading(target?.rankInGroup);
  const sample = finiteReading(group.rankedCompanies ?? group.validRawValues);
  const bits = [];
  if (rank != null) bits.push(`rank ${rank} of ${target?.totalInGroup ?? group.totalCompanies}`);
  if (sample != null) bits.push(`sample ${sample}`);
  if (group.status) bits.push(String(group.status));
  if (group.reason) bits.push(String(group.reason));
  return {
    state: "OBSERVED",
    operation: "peer_comparison",
    findings: {
      ...(rank != null ? { peerRank: { status: "OBSERVED", value: rank } } : {}),
      ...(sample != null ? { peerSample: { status: "OBSERVED", value: sample } } : {}),
    },
    summary: bits.length
      ? `Peer ${bits.join(". ")}`
      : "Peer group returned no rank for this symbol",
  };
}

/** Tool name -> classifier of its successful result. */
const EVIDENCE_BY_TOOL = Object.freeze({
  get_company_deep_dive: evidenceFromDeepDive,
  get_company_disclosures: evidenceFromFilings,
  screen_etf_heatmap: evidenceFromEtfHeatmap,
  get_metric_peer_evidence: evidenceFromPeer,
});

export function evidenceFromToolResult(tool, result, error) {
  if (error) return evidenceFromError(tool, error);
  const classify = Object.hasOwn(EVIDENCE_BY_TOOL, tool) ? EVIDENCE_BY_TOOL[tool] : null;
  if (classify) return classify(result);
  if (isScreenTool(tool)) return evidenceFromScreen(result);
  return { state: "OBSERVED", operation: tool, summary: "completed" };
}
