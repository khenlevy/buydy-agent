import { toIsoTime } from "../shared/isoTime.js";

/** Price-linked readings withheld from the receipt when sourceAsOf is older than 72h. */
export const PRICE_LINKED_READING_IDS = Object.freeze([
  "PriceToEarningsCurrent",
  "ValuationDCF_Upside",
  "ValuationLynch_Upside",
  "DividendYieldCurrent",
]);

export const PRICE_LINKED_FRESHNESS_MS = 72 * 60 * 60 * 1000;

export { isCashStatementStale } from "@buydy/se-agent-gateway";

function formatAgeSpan(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "0h";
  const minutes = Math.floor(ms / (60 * 1000));
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function bareReadingId(key) {
  return String(key || "").replace(/^(sector:|industry:|label:)/, "");
}

function isPriceLinkedKey(key) {
  if (key === "dcf" || key === "lynchUpside") return true;
  return PRICE_LINKED_READING_IDS.includes(bareReadingId(key));
}

/**
 * Age tag for a finding. Prefers source time over read time.
 *
 * @param {object} row
 * @param {Date} [now]
 */
export function readingAgeLabel(row, now = new Date()) {
  const source = toIsoTime(row?.sourceAsOf);
  const observed = toIsoTime(row?.observedAt);
  const whenIso = source || observed;
  if (!whenIso) return "";
  const ageMs = now.getTime() - new Date(whenIso).getTime();
  const span = formatAgeSpan(ageMs);
  return source ? `(source ${span} ago)` : `(read ${span} ago)`;
}

/**
 * Withhold only when a source time exists and is older than 72h.
 *
 * @param {object} row
 * @param {string} key
 * @param {Date} [now]
 */
export function isWithheldStaleReading(row, key, now = new Date()) {
  if (!isPriceLinkedKey(key)) return false;
  const source = toIsoTime(row?.sourceAsOf);
  if (!source) return false;
  return now.getTime() - new Date(source).getTime() > PRICE_LINKED_FRESHNESS_MS;
}

/**
 * @param {object|null} caseDoc
 * @param {Date} [now]
 */
export function caseHasStalePriceLinked(caseDoc, now = new Date()) {
  const findings = caseDoc?.findings || {};
  for (const [key, row] of Object.entries(findings)) {
    if (isWithheldStaleReading(row, key, now)) return true;
  }
  return false;
}

/**
 * Drop deep_dive from completed ops when price-linked source times are stale,
 * so the next action reopens a deep dive. Stored findings stay until replaced.
 *
 * @param {object|null} caseDoc
 * @param {Date} [now]
 */
export function effectiveCompletedOperations(caseDoc, now = new Date()) {
  const ops = Array.isArray(caseDoc?.completedOperations) ? [...caseDoc.completedOperations] : [];
  if (!caseHasStalePriceLinked(caseDoc, now)) return ops;
  return ops.filter((op) => op !== "deep_dive");
}

/**
 * @param {object} finding
 * @param {{ observedAt?: string, sourceAsOf?: string|null }} [times]
 */
/** One fresh deep dive is enough while the stored price source stays older than 72h. */
export const STALE_DIVE_RETRY_MS = 20 * 60 * 1000;

export function stampFindingTimes(finding, times = {}) {
  if (!finding || typeof finding !== "object") return finding;
  const observedAt = toIsoTime(times.observedAt) || finding.observedAt || null;
  const sourceAsOf = toIsoTime(times.sourceAsOf) || finding.sourceAsOf || null;
  return {
    ...finding,
    ...(observedAt ? { observedAt } : {}),
    ...(sourceAsOf ? { sourceAsOf } : {}),
  };
}
