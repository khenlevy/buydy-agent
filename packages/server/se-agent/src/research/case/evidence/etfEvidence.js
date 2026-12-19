import { finiteReading } from "../../../shared/numbers.js";
import { ETF_BRIEFING, ETF_LABEL_NOTE, ETF_RANK_NOTE, etfBriefingGapPhrases } from "../briefing.js";
import { percentileOrderText, screenMembers, screenRanks } from "../screenRanks.js";
import { upperSymbol } from "../symbols.js";
import { screenSessionLine } from "../walk/screenSession.js";

function finiteMap(source) {
  const out = {};
  if (!source || typeof source !== "object") return out;
  for (const [key, value] of Object.entries(source)) {
    const n = finiteReading(value);
    if (n == null) continue;
    out[key] = n;
  }
  return out;
}

function memberPercentiles(member) {
  return member.percentiles || member.labelPercentiles;
}

function findingsFromEtfMaps(raw, percentiles, label) {
  const findings = { etf: { status: "OBSERVED", label: label || null } };
  for (const [id, value] of Object.entries(finiteMap(raw))) {
    findings[id] = { status: "OBSERVED", value };
  }
  for (const [id, value] of Object.entries(finiteMap(percentiles))) {
    findings[`label:${id}`] = { status: "OBSERVED", value };
  }
  return findings;
}

function memberFindings(member) {
  return findingsFromEtfMaps(member.raw, memberPercentiles(member), member.labelId);
}

function etfBriefLine(member, { listGaps = false } = {}) {
  const findings = memberFindings(member);
  const present = [];
  for (const row of ETF_BRIEFING) {
    const raw = findings[row.id]?.value;
    const peer = findings[`label:${row.id}`]?.value;
    if (raw == null && peer == null) continue;
    const bits = [];
    if (raw != null) bits.push(`raw ${raw}`);
    if (peer != null) bits.push(`label percentile ${peer}`);
    present.push(`${row.name} ${bits.join(", ")}`);
  }
  const gaps = etfBriefingGapPhrases(findings);
  const label = member.labelId ? ` in ${member.labelId}` : "";
  const gapText = listGaps ? gaps.join("; ") : String(gaps.length);
  return `${upperSymbol(member.symbol)}${label}: ${present.join("; ") || "no briefing numbers"}. Gaps: ${gapText}.`;
}

/** An ETF label screen with no focused fund: the ranked list for the walk. */
function etfListEvidence(result, members) {
  const symbols = members
    .map((row) => upperSymbol(row.symbol))
    .filter(Boolean)
    .slice(0, 25);
  const ranks = screenRanks(result);
  const walk = ranks.length ? ranks.map((row) => row.symbol) : symbols;
  const order = percentileOrderText(ranks);
  return {
    state: "OBSERVED",
    operation: "screen",
    symbols: walk,
    ranks,
    summary: [
      `ETF screen matched ${symbols.length}.`,
      order ? `Percentile order: ${order}.` : "",
      screenSessionLine(walk),
      ...members.slice(0, 6).map((member) => etfBriefLine(member)),
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** The focused fund's row with the most label percentiles; the first wins a tie. */
function bestFocusedMember(members, focused) {
  let best = null;
  for (const member of members) {
    if (upperSymbol(member.symbol) !== focused) continue;
    const score = Object.keys(finiteMap(memberPercentiles(member) || {})).length;
    if (!best || score > best.score) best = { member, score };
  }
  return best?.member || null;
}

function etfBriefingEvidence(focused, member) {
  if (!member) {
    const findings = { etf: { status: "OBSERVED", label: null } };
    const gaps = etfBriefingGapPhrases(findings);
    return {
      state: "NOT_AVAILABLE",
      operation: "etf_briefing",
      findings,
      summary: `${focused} was not in this ETF label screen. Gaps: ${gaps.join("; ")}. ${ETF_LABEL_NOTE}`,
    };
  }
  const findings = memberFindings(member);
  const label = findings.etf.label ? ` in ${findings.etf.label}` : "";
  return {
    state: "OBSERVED",
    operation: "etf_briefing",
    findings,
    summary: [`${focused}${label}.`, etfBriefLine(member, { listGaps: true }), ETF_RANK_NOTE].join(
      " "
    ),
  };
}

export function evidenceFromEtfHeatmap(result) {
  const focused = upperSymbol(result?.focusedSymbol);
  const members = screenMembers(result);
  if (!focused) return etfListEvidence(result, members);
  return etfBriefingEvidence(focused, bestFocusedMember(members, focused));
}
