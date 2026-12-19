import { PRICE_LINKED_READING_IDS } from "../../research/readingFreshness.js";
import { toIsoTime } from "../../shared/isoTime.js";
import { finiteReading } from "../../shared/numbers.js";
import { symbolOf } from "./slateRows.js";

/** Deep-dive seat facts. Missing stamp stays unstamped so the gate does not treat it as zero. */
function liquidityFromCase(caseDoc, findings) {
  const stored = findings.seatLiquidity;
  const source = stored?.stamped ? stored : caseDoc?.liquidityStamped === true ? caseDoc : null;
  if (!source) {
    return {
      liquidityStamped: false,
      averageDailyDollarVolume20Usd: null,
      marketCapUsd: null,
      priceUsd: null,
    };
  }
  return {
    liquidityStamped: true,
    averageDailyDollarVolume20Usd: finiteReading(source.averageDailyDollarVolume20Usd),
    marketCapUsd: finiteReading(source.marketCapUsd),
    priceUsd: finiteReading(source.priceUsd),
  };
}

/** Findings that are context, not a reading to seat. */
const SKIP_FINDING_KEYS = new Set([
  "profile",
  "etf",
  "dcf",
  "filingNumbers",
  "peerComparison",
  "oneYearReturn",
  "peerRank",
  "peerSample",
  "cashQuality",
]);
const OPEN_STATUSES = new Set(["QUALIFIED", "DEFERRED", "OPEN"]);
const REJECTED_STATUSES = new Set(["REJECTED", "ERROR"]);

/**
 * Status gate. Returns `{ stop: value }` to return early, or null to convert the case.
 */
function statusGate(symbol, status, requireQualified) {
  if (requireQualified) return status === "QUALIFIED" ? null : { stop: null };
  if (REJECTED_STATUSES.has(status)) return { stop: { symbol, status: "REJECTED" } };
  return OPEN_STATUSES.has(status) ? null : { stop: null };
}

function findingEntries(findings) {
  return Object.entries(findings).filter(([, row]) => row && typeof row === "object");
}

/** Case signs, then finding values (DCF value fills ValuationDCF_Upside when absent). */
function signsFromCase(caseDoc, findings) {
  const signs = {};
  if (caseDoc?.signs && typeof caseDoc.signs === "object") {
    for (const [key, value] of Object.entries(caseDoc.signs)) {
      const n = finiteReading(value);
      if (n != null) signs[key] = n;
    }
  }
  for (const [key, row] of findingEntries(findings)) {
    if (key === "dcf") {
      const upside = finiteReading(row.value);
      if (upside != null && signs.ValuationDCF_Upside == null) signs.ValuationDCF_Upside = upside;
      continue;
    }
    if (SKIP_FINDING_KEYS.has(key)) continue;
    const n = finiteReading(row.value);
    if (n != null) signs[key] = n;
  }
  return signs;
}

/** Latest source stamp among price-linked findings (DCF, Lynch, and price-linked readings). */
function latestPriceStamp(findings) {
  let priceObservedAt = null;
  for (const [key, row] of findingEntries(findings)) {
    const bare = key.replace(/^(sector:|industry:|label:)/, "");
    const linked =
      key === "dcf" || key === "lynchUpside" || PRICE_LINKED_READING_IDS.includes(bare);
    if (!linked) continue;
    const iso = toIsoTime(row.sourceAsOf);
    if (iso && (!priceObservedAt || iso > priceObservedAt)) priceObservedAt = iso;
  }
  return priceObservedAt;
}

function isStoredQuality(quality) {
  return quality === "HIGH" || quality === "LOW";
}

/** Group identity of a fund: its label and duel vector. */
function fundFields(caseDoc, findings) {
  return {
    etfLabel: findings.etf?.label || caseDoc?.etfLabel || null,
    etfDuelVector: caseDoc?.etfDuelVector || findings.etfDuelVector || null,
    sector: null,
    industry: null,
  };
}

/** Group identity of a stock: its sector and industry. */
function stockFields(caseDoc, findings) {
  return {
    etfLabel: null,
    etfDuelVector: null,
    sector: findings.profile?.sector || caseDoc?.sector || null,
    industry: findings.profile?.industry || caseDoc?.industry || null,
  };
}

/** DCF quality, reason, and upside. A fund carries none. */
function valuationFields(fund, quality, caseDoc, findings, signs) {
  if (fund) return { dcfQuality: quality, dcfReason: null, upsidePct: null };
  return {
    dcfQuality: quality,
    dcfReason: findings.dcf?.reason || caseDoc?.dcfReason || null,
    upsidePct: finiteReading(findings.dcf?.value ?? signs.ValuationDCF_Upside),
  };
}

/**
 * Canonical converter from a research case document into an opportunity slate row.
 *
 * @param {object} caseDoc
 * @param {{ requireQualified?: boolean }} [options]
 */
export function caseToOpportunity(caseDoc, options = {}) {
  const symbol = symbolOf(caseDoc);
  if (!symbol) return null;
  const status = String(caseDoc?.status || "").toUpperCase();
  const gate = statusGate(symbol, status, options.requireQualified);
  if (gate) return gate.stop;
  const findings =
    caseDoc?.findings && typeof caseDoc.findings === "object" ? caseDoc.findings : {};
  const signs = signsFromCase(caseDoc, findings);
  const fund = findings.etf?.status === "OBSERVED" || caseDoc?.type === "etf";
  const quality = fund ? null : caseDoc?.dcfQuality || findings.dcf?.quality || null;
  if (!Object.keys(signs).length && !(options.requireQualified && isStoredQuality(quality))) {
    return null;
  }
  return {
    symbol,
    type: fund ? "etf" : "stock",
    ...(fund ? fundFields(caseDoc, findings) : stockFields(caseDoc, findings)),
    oneLiner: caseDoc?.reason || (status === "QUALIFIED" ? "Qualified" : ""),
    ...(status ? { researchStatus: status } : {}),
    signs,
    ...liquidityFromCase(caseDoc, findings),
    ...valuationFields(fund, quality, caseDoc, findings, signs),
    cashQuality: findings.cashQuality || null,
    metricsAsOf: toIsoTime(findings.metricsAsOf),
    priceObservedAt: latestPriceStamp(findings),
  };
}

export function qualifiedOpportunity(caseDoc) {
  return caseToOpportunity(caseDoc, { requireQualified: true });
}
