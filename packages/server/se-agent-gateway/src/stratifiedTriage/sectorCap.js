// Book cap per sector: too many holdings or too much equity already in one sector.
import { finiteNum } from "../evaluateGoal.js";

const MAX_SECTOR_HOLDINGS = 3;
const MAX_SECTOR_WEIGHT = 0.15;

/**
 * @param {Array<{ sector?: string|null, marketValueUsd?: number }>} holdings
 * @param {string} sector
 * @param {number|null|undefined} equityUsd
 */
export function sectorIsCapped(holdings, sector, equityUsd) {
  const rows = (Array.isArray(holdings) ? holdings : []).filter(
    (row) => String(row?.sector || "").trim() === sector
  );
  if (rows.length >= MAX_SECTOR_HOLDINGS) return true;
  const equity = finiteNum(equityUsd);
  if (equity == null || equity <= 0) return false;
  const value = rows.reduce((sum, row) => sum + (finiteNum(row.marketValueUsd) || 0), 0);
  return value / equity >= MAX_SECTOR_WEIGHT;
}
