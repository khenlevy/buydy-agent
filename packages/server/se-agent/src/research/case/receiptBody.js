import { formatCaseBuyBarLine } from "./buyBarLines.js";
import { dcfTags } from "./readingFormat.js";
import { upperSymbol, upperSymbolSet } from "./symbols.js";
import { isScreenTool } from "./toolKinds.js";
import { orderSymbolsForTrade } from "./walk/sessionOrder.js";
import { screenWalkSymbols } from "./walk/screenWalk.js";
import { refreshScreenSummary } from "./walk/screenSession.js";

const MODEL_SYMBOLS = 8;

/** Up to eight names for the model: the walk, else the clean ranked list. */
function symbolsForModel(evidence, now, earningsBySymbol = null, options = {}) {
  const walked = screenWalkSymbols(evidence, now, earningsBySymbol, options);
  if (walked.length) return walked.slice(0, MODEL_SYMBOLS);
  const excluded = upperSymbolSet(options.exclude);
  const rejects = upperSymbolSet(
    (Array.isArray(evidence?.storeRejects) ? evidence.storeRejects : []).map((row) => row?.symbol)
  );
  const clean = (evidence?.symbols || []).filter((sym) => {
    const up = upperSymbol(sym);
    return up && !rejects.has(up) && !excluded.has(up);
  });
  return orderSymbolsForTrade(clean, now, earningsBySymbol).slice(0, MODEL_SYMBOLS);
}

/** A saved deep-dive summary without the quality tag gets the DCF and buy-bar lead added. */
function deepDiveSummary(evidence, summary, now) {
  const { dcf } = evidence.findings;
  const { quality, upside } = dcfTags(dcf);
  const barLine = formatCaseBuyBarLine(evidence.findings, now).replace(/^- /, "");
  const prefix = [`DCF: ${dcf.status}${quality}${upside}`, barLine].filter(Boolean).join(". ");
  return summary ? summary.replace(/^DCF:\s*OBSERVED\.?\s*/i, `${prefix}. `) : prefix;
}

function needsDcfLead(evidence, summary) {
  return (
    evidence.operation === "deep_dive" &&
    Boolean(evidence.findings?.dcf) &&
    !/quality=/i.test(String(summary || ""))
  );
}

/** A screen's session sentence is rebuilt for now; a deep dive gets its DCF lead. */
function receiptSummary(evidence, isScreen, now, options) {
  if (isScreen) {
    return (evidence.symbols || []).length
      ? refreshScreenSummary(
          evidence.summary,
          evidence,
          now,
          evidence.earningsReportDates || null,
          options
        )
      : evidence.summary || null;
  }
  const summary = evidence.summary || null;
  return needsDcfLead(evidence, summary) ? deepDiveSummary(evidence, summary, now) : summary;
}

export function receiptBody(evidence, cached, now = new Date(), options = {}) {
  const isScreen = evidence.operation === "screen" || isScreenTool(evidence.tool);
  const summary = receiptSummary(evidence, isScreen, now, options);
  const earnings = evidence.earningsReportDates || null;
  return {
    evidenceId: evidence.fingerprint,
    cached: cached === true,
    state: evidence.state,
    operation: evidence.operation || null,
    ...(evidence.symbol ? { symbol: evidence.symbol } : {}),
    summary,
    ...(options.nextAction ? { nextAction: options.nextAction } : {}),
    findings: options.omitFindings === true ? undefined : evidence.findings || null,
    reason: evidence.reason || null,
    symbols: isScreen
      ? symbolsForModel(evidence, now, earnings, options)
      : evidence.symbols || null,
    retryAllowed: evidence.retryAllowed === true,
  };
}
