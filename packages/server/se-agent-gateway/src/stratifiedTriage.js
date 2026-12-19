// Triage order for screen rows: buy-bar pre-gate, sector cap, then round-robin across sectors.
import { isBuybackEtf } from "@buydy/se-etf-catalog";
import { buyBarPreGate } from "./buyBarPreGate.js";
import { roundRobin } from "./stratifiedTriage/roundRobin.js";
import { sectorOf, symbolOf } from "./stratifiedTriage/rowReaders.js";
import { sectorIsCapped } from "./stratifiedTriage/sectorCap.js";
import { picksForSector } from "./stratifiedTriage/sectorPicks.js";

export { sectorIsCapped } from "./stratifiedTriage/sectorCap.js";
export { indexDocAdmitted } from "./stratifiedTriage/indexDocRules.js";
export { stratifiedIndexQueue } from "./stratifiedTriage/indexQueue.js";

function isEtfRow(row) {
  return Boolean(row?.type === "etf" || row?.etfLabel || row?.label);
}

/** Splits rows into buyback ETF symbols, pre-gate rejections, and admitted stocks by sector. */
function sortRows(rows) {
  const rejected = [];
  const etfSymbols = [];
  /** @type {Map<string, object[]>} */
  const bySector = new Map();
  for (const row of rows) {
    const symbol = symbolOf(row);
    if (!symbol) continue;
    if (isEtfRow(row)) {
      if (isBuybackEtf(row.etfLabel || row.label)) etfSymbols.push(symbol);
      continue;
    }
    const gate = buyBarPreGate(row);
    if (gate.status === "REJECTED") {
      rejected.push({ symbol, reason: gate.reason });
      continue;
    }
    if (!gate.admit) continue;
    const sector = sectorOf(row);
    if (!sector) continue;
    const list = bySector.get(sector) || [];
    list.push(row);
    bySector.set(sector, list);
  }
  return { rejected, etfSymbols, bySector };
}

/**
 * Round-robin the soonest exchange's names across sectors.
 * ETFs are returned only when the label is buyback.
 *
 * @param {{
 *   rows?: object[],
 *   holdings?: Array<{ sector?: string|null, marketValueUsd?: number }>,
 *   equityUsd?: number|null,
 * }} input
 */
export function stratifiedTriage(input = {}) {
  const holdings = Array.isArray(input.holdings) ? input.holdings : [];
  const rows = Array.isArray(input.rows) ? input.rows : [];
  const { rejected, etfSymbols, bySector } = sortRows(rows);
  const sectorLists = [...bySector.entries()]
    .filter(([sector]) => !sectorIsCapped(holdings, sector, input.equityUsd))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, sectorRows]) => picksForSector(sectorRows));
  const symbols = roundRobin(sectorLists).map(symbolOf);
  return { symbols, etfSymbols, rejected };
}
