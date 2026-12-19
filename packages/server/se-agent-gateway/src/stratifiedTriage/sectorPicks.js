// One sector's triage order: walk the five dislocation axes, keep first sightings, then break industry runs.
import { limitIndustryRun } from "./industryRun.js";
import { industryThenSectorPercentile, readPercentile, readRaw, symbolOf } from "./rowReaders.js";

/** Sector percentile of net debt / EBITDA at or above this unlocks the levered axes. */
const LEVERED_DEBT_PERCENTILE = 0.5;
/** One-week drop at or below this counts as a plunge. */
const PLUNGE_WEEK_CHANGE = -0.05;

function leveredDebt(row) {
  const debt = readPercentile(row, "NetDebtToEBITDACurrent", "sector");
  return debt != null && debt >= LEVERED_DEBT_PERCENTILE;
}

/** Axis scorers in priority order. Higher score first; null leaves the row off that axis. */
const AXES = Object.freeze([
  (row) => readRaw(row, "LoserDislocationScore"),
  (row) => {
    if (!leveredDebt(row)) return null;
    const change = readRaw(row, "PriceChange6M");
    return change == null ? null : -change;
  },
  (row) => industryThenSectorPercentile(row, "FCFYieldCurrent"),
  (row) => industryThenSectorPercentile(row, "MultipleCompression1Y"),
  (row) => {
    const week = readRaw(row, "PriceChange1W");
    if (week == null || week > PLUNGE_WEEK_CHANGE || !leveredDebt(row)) return null;
    return readRaw(row, "PlungeDislocationScore");
  },
]);

function axisRows(rows, score) {
  return rows
    .map((row) => ({ row, score: score(row) }))
    .filter((item) => item.score != null)
    .sort((a, b) => b.score - a.score || symbolOf(a.row).localeCompare(symbolOf(b.row)));
}

/** @param {object[]} rows Admitted rows of one sector. */
export function picksForSector(rows) {
  const seen = new Set();
  const merged = [];
  for (const score of AXES) {
    for (const item of axisRows(rows, score)) {
      const symbol = symbolOf(item.row);
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      merged.push(item.row);
    }
  }
  return limitIndustryRun(merged);
}
