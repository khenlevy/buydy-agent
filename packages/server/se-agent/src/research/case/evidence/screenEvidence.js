import { screenCoverage } from "../../../decisions/decisionProblems.js";
import { cursorRanks, percentileOrderText } from "../screenRanks.js";
import { screenSessionLine } from "../walk/screenSession.js";

const MAX_TRIAGE_ROWS = 2000;

function hasTriage(result) {
  return Array.isArray(result?.readySymbols) || Array.isArray(result?.unreadableSymbols);
}

/** Ready / unreadable / stored-reject lists the walk reads, only when the screen split them. */
function triageMeta(result) {
  if (!hasTriage(result)) return {};
  return {
    readySymbols: result.readySymbols || [],
    unreadableSymbols: result.unreadableSymbols || [],
    storeRejects: Array.isArray(result?.storeRejects) ? result.storeRejects : [],
  };
}

export function evidenceFromScreen(result) {
  const ranks = cursorRanks(result);
  const symbols = ranks.map((row) => row.symbol);
  const earningsReportDates =
    result?.earningsReportDates && typeof result.earningsReportDates === "object"
      ? result.earningsReportDates
      : null;
  const matched = Number.isFinite(result?.matchedCountAfterFilter)
    ? result.matchedCountAfterFilter
    : symbols.length;
  const order = percentileOrderText(ranks);
  const triage = triageMeta(result);
  const screenShape = {
    symbols,
    ranks,
    earningsReportDates,
    ...triage,
    triageRows: Array.isArray(result?.triageRows)
      ? result.triageRows.slice(0, MAX_TRIAGE_ROWS)
      : [],
  };
  const sessionLine = screenSessionLine(screenShape, new Date(), earningsReportDates);
  const coverage = screenCoverage(result);
  const bySector = result?.symbolsBySector;
  return {
    state: "OBSERVED",
    operation: "screen",
    symbols,
    ranks,
    earningsReportDates,
    metricGaps: coverage.gaps,
    metricPresent: coverage.present,
    ...triage,
    ...(bySector && Object.keys(bySector).length ? { symbolsBySector: bySector } : {}),
    summary: order
      ? `Screen matched ${matched}. Percentile order: ${order}. ${sessionLine}`
      : `Screen matched ${matched}. ${sessionLine}`,
  };
}
