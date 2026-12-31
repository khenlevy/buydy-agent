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

/**
 * Sector of each screened stock. The research walk reads it to skip a sector the book has filled.
 * The full triage rows stay out of the saved screen: they would also reorder the walk.
 */
function sectorRowsOf(result) {
  return (Array.isArray(result?.triageRows) ? result.triageRows : [])
    .filter((row) => row?.symbol && row.sector && row.type !== "etf")
    .slice(0, MAX_TRIAGE_ROWS)
    .map((row) => ({ symbol: row.symbol, sector: row.sector }));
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
  const sectorRows = sectorRowsOf(result);
  return {
    state: "OBSERVED",
    operation: "screen",
    symbols,
    ranks,
    earningsReportDates,
    metricGaps: coverage.gaps,
    metricPresent: coverage.present,
    ...triage,
    ...(sectorRows.length ? { sectorRows } : {}),
    summary: order
      ? `Screen matched ${matched}. Percentile order: ${order}. ${sessionLine}`
      : `Screen matched ${matched}. ${sessionLine}`,
  };
}
