import { finiteReading } from "../shared/numbers.js";

function pct(value) {
  const n = finiteReading(value);
  if (n == null) return null;
  const points = Math.round(n * 1000) / 10;
  return `${points > 0 ? "+" : ""}${points}%`;
}

function reading(findings, id) {
  return finiteReading(findings?.[id]?.value ?? findings?.[id]);
}

/**
 * Weekly plunge label from stored numbers and the post-snapshot filing count.
 * A missing count does not invent a regime.
 *
 * @param {{
 *   priceChange1W?: number|null,
 *   sectorMedian1W?: number|null,
 *   shockAtr?: number|null,
 *   disclosureCount?: number|null,
 *   metricsAsOf?: string|null,
 * }} input
 */
export function classifyPlungeRegime(input = {}) {
  const week = finiteReading(input.priceChange1W);
  const sector = finiteReading(input.sectorMedian1W);
  const count = finiteReading(input.disclosureCount);
  if (week == null || count == null) return null;
  if (count > 0 && week <= -0.05) {
    return {
      regime: "POST_SNAPSHOT_NEWS_SHOCK",
      line: `PLUNGE_REGIME: POST_SNAPSHOT_NEWS_SHOCK (${count} disclosures published AFTER metrics.asOf — MUST INSPECT BEFORE QUALIFYING)`,
    };
  }
  if (week <= -0.07 && count === 0 && sector != null && sector <= -0.04) {
    const shock = finiteReading(input.shockAtr);
    const shockText = shock == null ? "ATR missing" : `${Math.round(shock * 10) / 10}x ATR`;
    const sectorText = pct(sector) || "sector median missing";
    return {
      regime: "UNANNOUNCED_SECTOR_CONTAGION",
      line: `PLUNGE_REGIME: UNANNOUNCED_SECTOR_CONTAGION (1W=${pct(week)}, ${shockText}, Sector1W=${sectorText}, 0 filings after metrics.asOf)`,
    };
  }
  return null;
}

export function plungeRegimeFromFindings(findings = {}) {
  return classifyPlungeRegime({
    priceChange1W: reading(findings, "PriceChange1W"),
    sectorMedian1W: reading(findings, "sectorMedian1w") ?? reading(findings, "SectorMedian1W"),
    shockAtr: reading(findings, "Shock1WAtr"),
    disclosureCount: findings?.postSnapshotDisclosures?.count,
    metricsAsOf: findings?.metricsAsOf || findings?.postSnapshotDisclosures?.asOf || null,
  });
}

export function postSnapshotFilingsRead(findings = {}) {
  const filed = findings?.postSnapshotFiling;
  return Boolean(filed?.read === true && filed?.publishedAfter);
}

export const NEWS_SHOCK_GATE_LINE = "NEWS_SHOCK_GATE: REQUIRED";

function earningsMissTrapActive(findings = {}) {
  const raw = findings?.EarningsMissTrap;
  if (raw === true) return true;
  return raw?.value === true;
}

/**
 * A post-snapshot filing or a fresh earnings miss must be read before a qualified close.
 * A completed post-snapshot read clears the gate.
 *
 * @param {object} [findings]
 */
export function newsShockGateRequired(findings = {}) {
  if (postSnapshotFilingsRead(findings)) return false;
  const count = finiteReading(findings?.postSnapshotDisclosures?.count);
  if (count != null && count > 0) return true;
  return earningsMissTrapActive(findings);
}
