import { PRICE_LINKED_FRESHNESS_MS } from "./readingFreshness.js";

const CASH_IDS = Object.freeze(["CashROECurrent", "CfoToNetIncomeCurrent", "FCFConversionCurrent"]);

const DOSSIER_LINE = /^([^:]+):\s(.*)\s\|\s(.*)\s\|\s(.*)\s\|\s(PASS|FAIL|PENDING)$/;

function finite(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseCell(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : trimmed;
}

function parseDossier(lines) {
  /** @type {Record<string, { raw: unknown, sector: unknown, industry: unknown }>} */
  const out = {};
  for (const text of lines || []) {
    const match = String(text).match(DOSSIER_LINE);
    if (!match) continue;
    out[match[1]] = {
      raw: parseCell(match[2]),
      sector: parseCell(match[3]),
      industry: parseCell(match[4]),
    };
  }
  return out;
}

function stampFresh(value, now) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return false;
  return now.getTime() - time < PRICE_LINKED_FRESHNESS_MS && now.getTime() >= time;
}

/**
 * A stored index row can stand in for a deep dive only while its stamps are inside 72h.
 * A present live price has to be fresh too.
 *
 * @param {object} indexDoc
 * @param {Date} [now]
 */
export function indexRowIsFresh(indexDoc, now = new Date()) {
  const metricsAsOf = indexDoc?.metricsAsOf || indexDoc?.asOf;
  if (!stampFresh(metricsAsOf, now)) return false;
  if (indexDoc?.livePriceAsOf && !stampFresh(indexDoc.livePriceAsOf, now)) return false;
  return true;
}

function cashReady(parsed) {
  return CASH_IDS.every((id) => {
    const value = finite(parsed[id]?.raw);
    return value != null && value > 0;
  });
}

function vectorReady(indexDoc) {
  return Array.isArray(indexDoc?.etfDuelVector) && indexDoc.etfDuelVector.length === 6;
}

/**
 * Complete means the six duel percentiles are present. A stock also needs the three cash ratios.
 * An ETF needs the stored label vector.
 *
 * @param {object} indexDoc
 * @param {ReturnType<typeof parseDossier>} [parsed]
 */
export function indexRowIsComplete(indexDoc, parsed = parseDossier(indexDoc?.dossierLines)) {
  const missing = Array.isArray(indexDoc?.missingDuelPercentiles)
    ? indexDoc.missingDuelPercentiles
    : [];
  if (missing.length > 0) return false;
  const etf = String(indexDoc?.assetType || "").toUpperCase() === "ETF";
  if (etf) return vectorReady(indexDoc);
  return cashReady(parsed);
}

function reading(value, sourceAsOf) {
  if (value == null || value === "") return null;
  return { status: "OBSERVED", value, sourceAsOf };
}

function putReading(findings, id, value, sourceAsOf) {
  const row = reading(value, sourceAsOf);
  if (row) findings[id] = row;
}

/**
 * Copy a fresh, complete index row onto an empty case.
 * Returns the same case when the row is stale, incomplete, or the case already has findings.
 *
 * @param {object} caseDoc
 * @param {object} indexDoc
 * @param {Date} [now]
 */
export function hydrateCaseFromIndex(caseDoc, indexDoc, now = new Date()) {
  if (!caseDoc?.symbol || !indexDoc) return caseDoc;
  if ((caseDoc.callsUsed || 0) > 0) return caseDoc;
  if (caseDoc.findings?.indexHydrated === true) return caseDoc;
  if (caseDoc.findings && Object.keys(caseDoc.findings).length > 0) return caseDoc;
  const parsed = parseDossier(indexDoc.dossierLines);
  if (!indexRowIsFresh(indexDoc, now) || !indexRowIsComplete(indexDoc, parsed)) return caseDoc;

  const sourceAsOf = String(indexDoc.metricsAsOf || indexDoc.asOf);
  const etf = String(indexDoc.assetType || "").toUpperCase() === "ETF";
  /** @type {Record<string, unknown>} */
  const findings = {
    indexHydrated: true,
    metricsAsOf: sourceAsOf,
  };
  if (indexDoc.livePriceAsOf) findings.livePriceAsOf = String(indexDoc.livePriceAsOf);

  if (etf) {
    findings.etf = {
      status: "OBSERVED",
      label: indexDoc.labelId || null,
    };
    findings.etfDuelVector = indexDoc.etfDuelVector;
  } else {
    const quality = parsed["valuationDCF.quality"]?.raw;
    const upside = finite(parsed.ValuationDCF_Upside?.raw);
    findings.dcf = {
      status: "OBSERVED",
      quality: quality == null ? "" : String(quality),
      value: upside,
      sourceAsOf,
    };
    findings.profile = {
      sector: indexDoc.sector || null,
      industry: indexDoc.industry || null,
    };
    for (const [id, cell] of Object.entries(parsed)) {
      if (id === "valuationDCF.quality" || id === "asOf") continue;
      putReading(findings, id, cell.raw, sourceAsOf);
      putReading(findings, `sector:${id}`, finite(cell.sector), sourceAsOf);
      putReading(findings, `industry:${id}`, finite(cell.industry), sourceAsOf);
    }
    const levels = indexDoc.duelPercentiles || {};
    for (const level of ["sector", "industry"]) {
      const bag = levels[level] || {};
      for (const [id, value] of Object.entries(bag)) {
        putReading(findings, `${level}:${id}`, finite(value), sourceAsOf);
      }
    }
  }

  return {
    ...caseDoc,
    sector: indexDoc.sector || caseDoc.sector || null,
    industry: indexDoc.industry || caseDoc.industry || null,
    etfLabel: etf ? indexDoc.labelId || null : caseDoc.etfLabel || null,
    etfDuelVector: etf ? indexDoc.etfDuelVector : caseDoc.etfDuelVector || null,
    findings,
    completedOperations: [...new Set([...(caseDoc.completedOperations || []), "peer_comparison"])],
  };
}
