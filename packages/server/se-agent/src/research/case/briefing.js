import { finiteReading } from "../../shared/numbers.js";

/** The stock briefing: each id is read raw, then as a sector and an industry percentile. */
export const BRIEFING_IDS = Object.freeze([
  "ValuationDCF_Upside",
  "ValuationLynch_Upside",
  "EBITDACurrent",
  "NetDebtToEBITDACurrent",
  "DebtToEquityCurrent",
  "PriceToEarningsCurrent",
]);

const BRIEFING_SHORT = Object.freeze({
  ValuationDCF_Upside: "DCF upside",
  ValuationLynch_Upside: "Lynch upside",
  EBITDACurrent: "EBITDA",
  NetDebtToEBITDACurrent: "net debt/EBITDA",
  DebtToEquityCurrent: "debt/equity",
  PriceToEarningsCurrent: "P/E",
});

const BRIEFING_PEER_LAYERS = Object.freeze([
  { prefix: "sector:", phrase: "sector percentile" },
  { prefix: "industry:", phrase: "industry percentile" },
]);

/** Fund fields stored on etf_metrics and ranked inside one label. */
export const ETF_BRIEFING = Object.freeze([
  { id: "etfExpenseRatio", name: "expense ratio", higher: false },
  { id: "dividendYield", name: "dividend yield", higher: true },
  { id: "etfReturn1Y", name: "1Y return", higher: true },
  { id: "etfTop10Weight", name: "top 10 weight", higher: false },
  { id: "etfHoldingsCount", name: "holdings count", higher: null },
  { id: "marketCap", name: "AUM", higher: true },
  { id: "DistanceFrom1YLow", name: "1Y low gap", higher: false },
]);

export const ETF_BRIEFING_LAYERS = Object.freeze([
  { prefix: "", phrase: "raw" },
  { prefix: "label:", phrase: "label percentile" },
]);

export const ETF_LABEL_NOTE = "A label percentile follows the raw value.";
export const ETF_RANK_NOTE = `${ETF_LABEL_NOTE} Higher is a better rank only when that metric says higher is better.`;

/** Findings keys that are records, not readings. */
const NON_READING_KEYS = new Set(["dcf", "filingNumbers", "peerComparison"]);

function etfRow(id) {
  return ETF_BRIEFING.find((row) => row.id === id) || null;
}

function layerPhrase(name, phrase) {
  return phrase === "raw" ? `${name} raw` : `${name} ${phrase}`;
}

function briefingPhrase(id, phrase, notApplicable) {
  if (id === "ValuationDCF_Upside" && phrase === "raw" && notApplicable) {
    return "DCF upside not applicable";
  }
  return layerPhrase(BRIEFING_SHORT[id] || id, phrase);
}

function toPresentSet(source) {
  if (source instanceof Set) return new Set(source);
  const keys = new Set();
  if (!source || typeof source !== "object") return keys;
  for (const [key, value] of Object.entries(source)) {
    if (NON_READING_KEYS.has(key)) continue;
    const raw = value && typeof value === "object" ? value.value : value;
    if (finiteReading(raw) != null) keys.add(key);
  }
  if (keys.has("lynchUpside")) keys.add("ValuationLynch_Upside");
  if (finiteReading(source.dcf?.value) != null) keys.add("ValuationDCF_Upside");
  return keys;
}

export function isBriefingSignKey(key) {
  if (key === "lynchUpside") return true;
  const bare = String(key || "").replace(/^(sector:|industry:|label:)/, "");
  if (BRIEFING_IDS.includes(bare)) return true;
  return etfRow(bare) != null;
}

export function etfMetricMeta(id) {
  const text = String(id || "");
  const row = etfRow(text.replace(/^label:/, ""));
  if (!row) return null;
  if (text.startsWith("label:")) {
    return { name: `${row.name} label percentile`, higher: row.higher };
  }
  return { name: row.name, higher: row.higher };
}

export function isEtfFindings(findings) {
  return findings?.etf?.status === "OBSERVED";
}

export function dcfIsNotApplicable(findings) {
  const dcf = findings?.dcf;
  if (!dcf) return false;
  if (finiteReading(dcf.value) != null) return false;
  return dcf.status === "NOT_APPLICABLE" || dcf.quality === "N/A";
}

export function etfBriefingGapPhrases(source) {
  const present = toPresentSet(source);
  const phrases = [];
  for (const row of ETF_BRIEFING) {
    if (!present.has(row.id)) {
      phrases.push(layerPhrase(row.name, "raw"));
      continue;
    }
    if (!present.has(`label:${row.id}`)) phrases.push(layerPhrase(row.name, "label percentile"));
  }
  return phrases;
}

/**
 * One phrase per missing briefing layer. A stored number is not a gap.
 * DCF quality N/A with no upside is "DCF upside not applicable", not a raw hole.
 *
 * @param {object | Set<string>} source findings or a signs map
 * @param {{ dcfNotApplicable?: boolean }} [options]
 */
export function briefingGapPhrases(source, { dcfNotApplicable = false } = {}) {
  const present = toPresentSet(source);
  const phrases = [];
  for (const id of BRIEFING_IDS) {
    const rawPresent =
      present.has(id) || (id === "ValuationLynch_Upside" && present.has("lynchUpside"));
    if (!rawPresent) {
      phrases.push(briefingPhrase(id, "raw", dcfNotApplicable && id === "ValuationDCF_Upside"));
      continue;
    }
    for (const layer of BRIEFING_PEER_LAYERS) {
      if (present.has(`${layer.prefix}${id}`)) continue;
      phrases.push(briefingPhrase(id, layer.phrase, false));
    }
  }
  return phrases;
}

/** Stock briefing gaps, with a DCF quality N/A named as not applicable. */
export function stockBriefingGaps(findings) {
  return briefingGapPhrases(findings, {
    dcfNotApplicable: dcfIsNotApplicable(findings),
  });
}

export function caseGapPhrases(findings) {
  if (isEtfFindings(findings)) return etfBriefingGapPhrases(findings);
  return stockBriefingGaps(findings);
}
