// Field readers for screen rows and index docs: symbol, sector, industry, stored raw and percentile readings.
import { finiteNum } from "../evaluateGoal.js";

/** Trimmed upper-case symbol; "" when missing. */
export function symbolOf(row) {
  return String(row?.symbol || "")
    .trim()
    .toUpperCase();
}

/** Trimmed sector, or null when blank. */
export function sectorOf(row) {
  const sector = String(row?.sector || "").trim();
  return sector || null;
}

/** Trimmed industry; "" when missing. */
export function industryOf(row) {
  return String(row?.industry || "").trim();
}

/** Stored reading from `raw`, then `metrics`, then `signs`. */
export function readRaw(row, id) {
  return finiteNum(row?.raw?.[id] ?? row?.metrics?.[id] ?? row?.signs?.[id]);
}

/** Stored percentile at `level` ("sector" or "industry"). */
export function readPercentile(row, id, level) {
  return finiteNum(row?.percentiles?.[level]?.[id] ?? row?.metrics?.percentiles?.[level]?.[id]);
}

/** Industry percentile, else the sector percentile. */
export function industryThenSectorPercentile(row, id) {
  return readPercentile(row, id, "industry") ?? readPercentile(row, id, "sector");
}
