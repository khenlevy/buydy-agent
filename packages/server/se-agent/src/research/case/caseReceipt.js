import { finiteReading } from "../../shared/numbers.js";
import {
  NEWS_SHOCK_GATE_LINE,
  newsShockGateRequired,
  plungeRegimeFromFindings,
} from "../plungeRegime.js";
import {
  caseHasStalePriceLinked,
  effectiveCompletedOperations,
  isWithheldStaleReading,
  readingAgeLabel,
} from "../readingFreshness.js";
import {
  caseGapPhrases,
  ETF_BRIEFING_LAYERS,
  ETF_RANK_NOTE,
  etfMetricMeta,
  isEtfFindings,
} from "./briefing.js";
import { formatCaseBuyBarLine, formatFilingsCheck, formatGateVerdicts } from "./buyBarLines.js";
import { nextResearchAction } from "./caseLifecycle.js";
import { dcfTags } from "./readingFormat.js";

/** Findings keys that are records or have their own receipt line, not grid rows. */
const METRIC_SKIP = new Set([
  "dcf",
  "lynchUpside",
  "oneYearReturn",
  "profile",
  "peerComparison",
  "filingNumbers",
  "etf",
]);

function withAge(text, row, now) {
  const age = readingAgeLabel(row, now);
  return age ? `${text} ${age}` : text;
}

function priorDeferredAge(closedAt, now) {
  const ms = now.getTime() - new Date(closedAt || 0).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const hours = Math.round(ms / (60 * 60 * 1000));
  if (hours >= 48) return ` (${Math.round(hours / 24)}d ago)`;
  return ` (${Math.max(1, hours)}h ago)`;
}

function priorDeferredLine(prior, now) {
  if (!prior) return "";
  const question = prior.remainingQuestions?.[0] || "none";
  const age = priorDeferredAge(prior.closedAt, now);
  return `PRIOR_DEFERRED${age}: ${prior.reason || "no reason"} | Open Question: ${question}`;
}

function metricCell(findings, key, now) {
  const row = findings[key];
  if (!row || typeof row !== "object") return "";
  if (isWithheldStaleReading(row, key, now)) return "STALE";
  const n = finiteReading(row.value);
  if (n == null) return row.status || "";
  return String(n);
}

function metricAge(findings, id, now) {
  return (
    readingAgeLabel(findings[id], now) ||
    readingAgeLabel(findings[`industry:${id}`], now) ||
    readingAgeLabel(findings[`sector:${id}`], now) ||
    ""
  );
}

/** "id: raw | industry | sector | age" for each bare reading on the case. */
function formatMetricGrid(findings, now) {
  return Object.keys(findings)
    .filter((key) => !METRIC_SKIP.has(key) && !key.includes(":"))
    .map((id) => {
      const raw = metricCell(findings, id, now);
      const industry = metricCell(findings, `industry:${id}`, now);
      const sector = metricCell(findings, `sector:${id}`, now);
      if (!raw && !industry && !sector) return null;
      return `${id}: ${raw} | ${industry} | ${sector} | ${metricAge(findings, id, now)}`;
    })
    .filter(Boolean);
}

function formatReadingValue(key, row, now) {
  if (isWithheldStaleReading(row, key, now)) return null;
  const n = finiteReading(row?.value);
  if (n == null && row?.status !== "OBSERVED" && row?.status !== "NOT_APPLICABLE") return null;
  const age = readingAgeLabel(row, now);
  if (n == null) return age ? `${row.status} ${age}` : row.status || null;
  return age ? `${n} ${age}` : String(n);
}

/** Header lines: identity, prior deferral, plunge regime, news gate and gate verdicts. */
function headerLines(caseDoc, findings, now) {
  const lines = [`ACTIVE CASE: ${caseDoc.symbol}`, `Status: ${caseDoc.status || "OPEN"}`];
  const prior = priorDeferredLine(caseDoc.priorContext, now);
  if (prior) lines.push(prior);
  const plunge = plungeRegimeFromFindings(findings);
  if (plunge?.line) lines.push(plunge.line);
  if (newsShockGateRequired(findings)) lines.push(NEWS_SHOCK_GATE_LINE);
  const verdicts = formatGateVerdicts(findings, now);
  if (verdicts) lines.push(verdicts);
  return lines;
}

function dcfLine(dcf, now) {
  const { quality, upside } = dcfTags(dcf);
  const reason = dcf.reason ? `, ${dcf.reason}` : "";
  return withAge(`- DCF: ${dcf.status}${quality}${upside}${reason}`, dcf, now);
}

/** Stock-only lines: DCF, buy bar, Lynch, 1Y return, profile and the metric grid. */
function stockLines(findings, now) {
  const lines = [];
  if (findings.dcf && !isWithheldStaleReading(findings.dcf, "dcf", now)) {
    lines.push(dcfLine(findings.dcf, now));
  }
  const barLine = formatCaseBuyBarLine(findings, now);
  if (barLine) lines.push(barLine);
  const lynch = findings.lynchUpside;
  if (lynch && !isWithheldStaleReading(lynch, "lynchUpside", now)) {
    lines.push(withAge(`- Lynch upside: ${lynch.value}`, lynch, now));
  }
  if (findings.oneYearReturn) {
    lines.push(
      withAge(`- 1Y return: ${findings.oneYearReturn.value}`, findings.oneYearReturn, now)
    );
  }
  if (findings.profile?.sector || findings.profile?.industry) {
    lines.push(
      `- Sector: ${findings.profile.sector || "unknown"}. Industry: ${findings.profile.industry || "unknown"}.`
    );
  }
  lines.push(...formatMetricGrid(findings, now));
  return lines;
}

function etfLayerKeys(findings, prefix) {
  return Object.entries(findings).filter(([key]) => {
    if (key === "etf") return false;
    if (prefix) return key.startsWith(prefix);
    return !key.includes(":");
  });
}

/** Fund-only lines: label, then raw and label-percentile readings. */
function etfLines(findings, now) {
  const lines = [];
  if (findings.etf.label) lines.push(`Fund label: ${findings.etf.label}`);
  for (const { prefix, phrase } of ETF_BRIEFING_LAYERS) {
    const title = phrase === "raw" ? "Raw" : "Label percentile";
    const bits = etfLayerKeys(findings, prefix)
      .map(([key, row]) => {
        const printed = formatReadingValue(key, row, now);
        if (printed == null) return null;
        const id = prefix ? key.slice(prefix.length) : key;
        const meta = etfMetricMeta(prefix ? key : id);
        return `${meta?.name || id} ${printed}`;
      })
      .filter(Boolean);
    if (bits.length) lines.push(`- ${title}: ${bits.join("; ")}`);
  }
  lines.push(ETF_RANK_NOTE);
  return lines;
}

/** Gaps, staleness note, call/pass counts, and the next action while the case is open. */
function footerLines(caseDoc, findings, now) {
  const lines = [];
  const gaps = caseGapPhrases(findings);
  if (gaps.length) {
    lines.push(`Gaps: ${gaps.join("; ")}.`);
    lines.push(
      "A gap is not a win and not a loss. Repeat every gap in the close reason and say whether this name still ranks against the board."
    );
  }
  if (caseHasStalePriceLinked(caseDoc, now)) {
    lines.push(
      "Price-linked readings with a source older than 72h are withheld from this receipt until a fresh deep dive."
    );
  }
  lines.push(`Calls on this case: ${caseDoc.callsUsed || 0}.`);
  lines.push(
    `Passes on this case: ${caseDoc.passCount || 0}. The run stays open until the agent is stopped.`
  );
  const opsForPrompt = effectiveCompletedOperations(caseDoc, now);
  if (opsForPrompt.length) {
    lines.push(`Do not request again: ${opsForPrompt.join(", ")}`);
  }
  if (!caseDoc.status || caseDoc.status === "OPEN") {
    lines.push(nextResearchAction(caseDoc, now));
  }
  return lines;
}

export function formatCaseReceipt(caseDoc, now = new Date()) {
  if (!caseDoc?.symbol) return "";
  const findings = caseDoc.findings || {};
  const etf = isEtfFindings(findings);
  const lines = [...headerLines(caseDoc, findings, now), ...(etf ? [] : stockLines(findings, now))];
  if (findings.peerComparison) lines.push("- Peer comparison: completed");
  if (findings.filingNumbers) lines.push(formatFilingsCheck(findings.filingNumbers));
  if (etf) lines.push(...etfLines(findings, now));
  lines.push(...footerLines(caseDoc, findings, now));
  return lines.join("\n");
}

function formatCentralTime(iso) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function formatCloseLine(closed) {
  if (!closed?.symbol) return "";
  const findings = closed.findings || {};
  const bits = [`${closed.status} ${closed.symbol}.`, closed.reason || ""];
  if (findings.dcf) {
    bits.push(
      `DCF ${findings.dcf.status}${findings.dcf.reason ? ` (${findings.dcf.reason})` : ""}.`
    );
  }
  if (findings.lynchUpside?.value != null) bits.push(`Lynch upside ${findings.lynchUpside.value}.`);
  if (findings.filingNumbers) bits.push(`Filings ${findings.filingNumbers.status}.`);
  bits.push(
    closed.nextEligibleAt
      ? `Eligible again ${formatCentralTime(closed.nextEligibleAt)} Central.`
      : "Eligible again now."
  );
  if (closed.nextSymbol) bits.push(`Next name is ${closed.nextSymbol}.`);
  return bits.filter(Boolean).join(" ");
}
