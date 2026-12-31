import { caseGapPhrases } from "../research/researchCase.js";

/** A share class or preferred line carries a hyphen: `HUSQ-B.ST`, `BCE-PI.TO`. */
const SYMBOL_PATTERN = /(?<![A-Z0-9-])[A-Z0-9]{1,8}(?:-[A-Z0-9]{1,4})*\.[A-Z]{2,5}\b/g;

export function symbolsInText(text) {
  const found =
    String(text || "")
      .toUpperCase()
      .match(SYMBOL_PATTERN) || [];
  return [...new Set(found)];
}

function uncoveredGaps(reason, gaps) {
  let text = String(reason || "").toLowerCase();
  const missing = [];
  const ordered = [...gaps].sort((a, b) => b.length - a.length);
  for (const phrase of ordered) {
    const needle = phrase.toLowerCase();
    const at = text.indexOf(needle);
    if (at === -1) {
      missing.push(phrase);
      continue;
    }
    text = `${text.slice(0, at)} ${text.slice(at + needle.length)}`;
  }
  return missing;
}

const FILING_WORDS = /filing|disclosure|attachment/i;

/**
 * Only a claim about peer percentiles contradicts stored percentiles. "No peer comparison
 * possible" means the duel did not run (ABG.JSE, GUJGASLTD.NSE, 2026-12-10), not that the
 * percentiles are missing.
 */
const PEER_PERCENTILE_DENIAL = /\b(no|missing) peer (percentiles?|ranks?|ranking)\b/i;

/**
 * The reason without what it says about filings. A field or sentence is split at ";" and once
 * a clause names filings, the clauses after it in the same field are about filings too:
 * "filing extraction returned UNREADABLE; no usable numbers" (MZTF.TA, 2026-12-10). The reason
 * is often JSON, so a field boundary (`","`) ends a field like a sentence end does.
 */
export function nonFilingText(reason) {
  const kept = [];
  for (const field of String(reason || "").split(/(?<=[.!?])\s+|\n+|"\s*,\s*"/)) {
    let filing = false;
    for (const clause of field.split(/;\s*/)) {
      if (FILING_WORDS.test(clause)) filing = true;
      if (!filing) kept.push(clause);
    }
  }
  return kept.join(" ");
}

function mismatch(code, extra = {}, detail = "") {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  Object.assign(error, extra);
  return error;
}

/**
 * A conclusion may be saved only for the open case, and only from evidence about that symbol.
 *
 * @param {{ symbol?: string, reason?: string }} decision
 * @param {{ symbol?: string }} activeCase
 * @param {Array<{ subjectSymbol?: string, isComparator?: boolean }>} [evidence]
 * @param {{ briefing?: boolean }} [options] `briefing: false` skips the contradiction and Gap
 *   checks (a deferral concludes nothing); the symbol and evidence rules still apply.
 */
export function validateDecision(decision, activeCase, evidence = [], options = {}) {
  if (!activeCase?.symbol) {
    throw mismatch(
      "NO_ACTIVE_CASE",
      {},
      "Open a stock or ETF case before calling close_research_case."
    );
  }
  const symbol = String(decision?.symbol || activeCase.symbol).toUpperCase();
  if (symbol !== activeCase.symbol) {
    throw mismatch(
      "DECISION_SYMBOL_MISMATCH",
      { foreign: [symbol] },
      `Active case is ${activeCase.symbol}, not ${symbol}.`
    );
  }
  const allowed = new Set(
    (Array.isArray(decision?.allowedSymbols) ? decision.allowedSymbols : [])
      .map((item) => String(item || "").toUpperCase())
      .filter(Boolean)
  );
  const foreign = symbolsInText(decision?.reason).filter((item) => {
    if (item === activeCase.symbol) return false;
    return !allowed.has(item);
  });
  if (foreign.length) {
    throw mismatch(
      "DECISION_SYMBOL_MISMATCH",
      { foreign },
      `Reason mentions ${foreign.join(", ")}; mention only ${activeCase.symbol}${allowed.size ? ` and ${[...allowed].join(", ")}` : ""}.`
    );
  }
  if (options.briefing === false) return evidenceSymbolCheck(activeCase, evidence);
  const findings = activeCase.findings || {};
  const reason = String(decision?.reason || "");
  const nonFilingSentences = nonFilingText(reason);
  const hasRaw = Object.entries(findings).some(([key, row]) => {
    if (key.includes(":") || key === "dcf" || key === "lynchUpside" || key === "oneYearReturn")
      return false;
    if (
      key === "peerComparison" ||
      key === "filingNumbers" ||
      key === "peerRank" ||
      key === "peerSample"
    ) {
      return false;
    }
    const n = Number(row?.value);
    return Number.isFinite(n);
  });
  const hasPercentile = Object.keys(findings).some(
    (key) => key.startsWith("sector:") || key.startsWith("industry:") || key.startsWith("label:")
  );
  if (
    hasRaw &&
    /no (raw )?metrics|no numeric|not populated|no usable (fields|numbers)/i.test(
      nonFilingSentences
    )
  ) {
    throw mismatch(
      "BRIEFING_CONTRADICTION",
      { foreign: [] },
      `${activeCase.symbol} has stored raw metrics on the case; cite those stored metrics (only filings may say unreadable).`
    );
  }
  if (hasPercentile && PEER_PERCENTILE_DENIAL.test(nonFilingSentences)) {
    throw mismatch(
      "BRIEFING_CONTRADICTION",
      { foreign: [] },
      `${activeCase.symbol} already has stored sector/industry percentiles on the case; cite the stored percentiles.`
    );
  }
  const gaps = caseGapPhrases(findings);
  const uncovered = uncoveredGaps(reason, gaps);
  if (
    uncovered.length ||
    (gaps.length && /nothing missing|all metrics|complete briefing|no gaps/i.test(reason))
  ) {
    const reqGaps = uncovered.length ? uncovered : gaps;
    throw mismatch(
      "BRIEFING_GAP",
      { foreign: [], gaps: reqGaps },
      `Include every exact Gap phrase in reason: ${reqGaps.join("; ")}`
    );
  }
  return evidenceSymbolCheck(activeCase, evidence);
}

function evidenceSymbolCheck(activeCase, evidence) {
  for (const item of evidence) {
    if (item?.subjectSymbol && item.subjectSymbol !== activeCase.symbol && !item.isComparator) {
      throw mismatch("EVIDENCE_SYMBOL_MISMATCH", { foreign: [item.subjectSymbol] });
    }
  }
  return true;
}
