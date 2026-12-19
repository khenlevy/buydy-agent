import {
  BUY_QUALITY_CASH_IDS,
  inspectBuyQualityBar,
  MIN_DCF_UPSIDE,
} from "../../decisions/buyQualityBar.js";
import { finiteReading } from "../../shared/numbers.js";
import { isCashStatementStale, isWithheldStaleReading } from "../readingFreshness.js";
import { isEtfFindings } from "./briefing.js";
import { formatCashPct, formatRatio, pctTenths } from "./readingFormat.js";

const STALE_CASH = Object.freeze({ quality: "N/A", reasonCode: "STALE" });

function inspectEtfBar(findings) {
  return inspectBuyQualityBar({
    type: "etf",
    etfLabel: findings.etf?.label || "",
  });
}

/**
 * The stock buy bar read from case findings. A price-linked DCF older than 72h and a
 * stale cash-quality source are withheld, so they cannot clear the bar.
 *
 * @param {object} findings
 * @param {Date} now
 */
function inspectStockBar(findings, now) {
  const withheld =
    isWithheldStaleReading(findings.dcf, "dcf", now) ||
    isWithheldStaleReading(findings.ValuationDCF_Upside, "ValuationDCF_Upside", now);
  const upside = withheld
    ? null
    : finiteReading(findings.dcf?.value ?? findings.ValuationDCF_Upside?.value);
  const signs = {};
  if (upside != null) signs.ValuationDCF_Upside = upside;
  for (const id of BUY_QUALITY_CASH_IDS) {
    const value = finiteReading(findings[id]?.value);
    if (value != null) signs[id] = value;
  }
  const check = inspectBuyQualityBar({
    type: "stock",
    dcfQuality: withheld ? "" : findings.dcf?.quality || "",
    dcfReason: findings.dcf?.reason || null,
    upsidePct: upside,
    signs,
    cashQuality: isCashStatementStale(findings.cashQuality, now)
      ? STALE_CASH
      : findings.cashQuality,
  });
  return { check, withheld, upside, signs };
}

function hasStockReading(findings) {
  if (findings.dcf) return true;
  return Object.entries(findings).some(
    ([key, row]) => !key.includes(":") && finiteReading(row?.value) != null
  );
}

/**
 * Cash ratios the bar cleared on. A top-level metric reading is shown first; the
 * stored cash-quality record fills a ratio the metrics did not carry.
 */
function clearedCashRatios(signs, cashFinding) {
  return {
    cashRoe: signs.CashROECurrent ?? finiteReading(cashFinding?.cashRoe),
    cfoToNetIncome: signs.CfoToNetIncomeCurrent ?? finiteReading(cashFinding?.cfoToNetIncome),
    fcfConversion: signs.FCFConversionCurrent ?? finiteReading(cashFinding?.fcfConversion),
  };
}

/**
 * One "- Buy bar: CLEARS|FAILS (...)" line, or "" when the case holds no stock reading.
 *
 * @param {object} findings
 * @param {Date} [now]
 */
export function formatCaseBuyBarLine(findings, now = new Date()) {
  if (isEtfFindings(findings)) {
    const etfCheck = inspectEtfBar(findings);
    return etfCheck.clears
      ? "- Buy bar: CLEARS (fund label is buyback)"
      : `- Buy bar: FAILS (${etfCheck.blockers.join("; ")})`;
  }
  if (!hasStockReading(findings)) return "";
  const { check, withheld, upside, signs } = inspectStockBar(findings, now);
  if (check.clears && upside != null) {
    const cash = clearedCashRatios(signs, findings.cashQuality);
    return `- Buy bar: CLEARS (DCF HIGH ${pctTenths(upside)}%, CashROE ${pctTenths(cash.cashRoe)}%, CFO/NI ${Number(cash.cfoToNetIncome.toFixed(2))}x, FCFConv ${Number(cash.fcfConversion.toFixed(2))}x)`;
  }
  const staleNote = withheld ? "; price-linked DCF withheld (>72h source)" : "";
  return `- Buy bar: FAILS (${check.blockers.join("; ")}${staleNote})`;
}

function formatCashQualityCheck(finding, now = new Date()) {
  if (!finding || finding.status === "MISSING") {
    return "CASH_QUALITY_CHECK: FAIL (Quality=N/A | Reason=MISSING_DATA — WITHHELD FROM BUY GATE)";
  }
  const quality = String(finding.quality || "N/A").toUpperCase();
  if (isCashStatementStale(finding, now)) {
    return `CASH_QUALITY_CHECK: FAIL (Quality=${quality} | Reason=STALE — WITHHELD FROM BUY GATE)`;
  }
  const ratiosOk = [finding.cashRoe, finding.cfoToNetIncome, finding.fcfConversion].every(
    (value) => Number.isFinite(value) && value > 0
  );
  if (quality === "HIGH" && ratiosOk) {
    return `CASH_QUALITY_CHECK: PASS (Quality=HIGH | CashROE=${formatCashPct(finding.cashRoe)} | CFO/NI=${formatRatio(finding.cfoToNetIncome)} | FCFConv=${formatCashPct(finding.fcfConversion)})`;
  }
  const reason = finding.reasonCode || (quality === "LOW" ? "NON_POSITIVE_RATIO" : "MISSING_DATA");
  return `CASH_QUALITY_CHECK: FAIL (Quality=${quality} | Reason=${reason} — WITHHELD FROM BUY GATE)`;
}

function filingDate(value) {
  const ms = new Date(value || 0).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return new Date(ms).toISOString().slice(0, 10);
}

export function formatFilingsCheck(filing) {
  if (!filing?.status) return "FILINGS_CHECK: UNREAD";
  if (filing.status !== "OBSERVED") {
    return filing.reason
      ? `FILINGS_CHECK: ${filing.status} (${filing.reason})`
      : `FILINGS_CHECK: ${filing.status}`;
  }
  const date = filingDate(filing.latestPublishedAt);
  const flags =
    Array.isArray(filing.riskFlags) && filing.riskFlags.length
      ? filing.riskFlags.join(", ")
      : "NONE";
  const summary = filing.summary ? ` | Summary: ${filing.summary}` : "";
  return `FILINGS_CHECK: OBSERVED${date ? ` (${date})` : ""} | Flags: ${flags}${summary}`;
}

function filingsPeerLines(findings) {
  const filings = formatFilingsCheck(findings.filingNumbers);
  const peer = findings.peerComparison ? "PEER_CHECK: READ" : "PEER_CHECK: UNREAD";
  return `${filings}\n${peer}`;
}

function stockDcfCheckLine(findings, now) {
  const { check, withheld, upside } = inspectStockBar(findings, now);
  const dcfBlockers = check.blockers.filter((line) => /DCF|Upside/i.test(line));
  const upsideText = upside == null ? "missing" : `${pctTenths(upside)}%`;
  const dcfDetail = withheld
    ? "price-linked reading withheld, source older than 72h; quality invalid for buy"
    : dcfBlockers.join("; ") ||
      `upside ${upsideText} >= ${Math.round(MIN_DCF_UPSIDE * 100)}%; quality HIGH`;
  const dcfFail = withheld || dcfBlockers.length > 0;
  return `DCF_CHECK: ${dcfFail ? "FAIL" : "PASS"} (${dcfDetail})`;
}

/**
 * DCF, cash quality, filings and peer verdict lines for the case receipt.
 *
 * @param {object} findings
 * @param {Date} [now]
 */
export function formatGateVerdicts(findings, now = new Date()) {
  if (!findings || typeof findings !== "object") return "";
  if (isEtfFindings(findings)) {
    const check = inspectEtfBar(findings);
    const detail = check.blockers.join("; ") || "buyback label";
    return [
      `DCF_CHECK: ${check.clears ? "PASS" : "FAIL"} (${detail})`,
      filingsPeerLines(findings),
    ].join("\n");
  }
  return [
    stockDcfCheckLine(findings, now),
    formatCashQualityCheck(findings.cashQuality, now),
    filingsPeerLines(findings),
  ].join("\n");
}
