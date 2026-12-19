import { clearsBuyQualityBar } from "../../decisions/buyQualityBar.js";
import { finiteReading } from "../../shared/numbers.js";
import { upsideOf } from "./slateRows.js";

const NOTE_CAP = 110;

function fmtPctShort(val) {
  const n = finiteReading(val);
  if (n == null) return null;
  const pct = Math.round(n * 1000) / 10;
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

function fmtRatioShort(val) {
  const n = finiteReading(val);
  if (n == null) return null;
  return Number(n.toFixed(2)).toString();
}

function cleanAnalystNote(oneLiner) {
  const cleaned = String(oneLiner || "")
    .replace(/^Thesis:\s*[^.]+\.\s*/i, "")
    .replace(/\bGaps:\s*[\s\S]*$/i, "")
    .replace(/\bEligible again\b[^.]*\.?/gi, "")
    .replace(
      /\b(Step limit reached|Research (time|call) budget exhausted|Two passes were used|Opened from the screen|Open-market scan time)[^.]*\.?/gi,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || /^qualified\.?$/i.test(cleaned)) return "";
  return cleaned.length > NOTE_CAP ? `${cleaned.slice(0, NOTE_CAP - 3).trimEnd()}…` : cleaned;
}

/** Push `${label} ${formatted}` (plus suffix) when the reading is stored. */
function pushReading(bits, label, formatted, suffix = "") {
  if (formatted) bits.push(`${label} ${formatted}${suffix}`);
}

function etfBits(row, signs, clears) {
  const bits = [row.etfLabel ? `ETF (${row.etfLabel})` : "ETF"];
  const exp = finiteReading(signs.etfExpenseRatio);
  if (exp != null) bits.push(`ER ${Number((exp * 100).toFixed(2))}%`);
  pushReading(bits, "Yield", fmtPctShort(signs.dividendYield));
  pushReading(bits, "1Y", fmtPctShort(signs.etfReturn1Y));
  bits.push(clears ? "Buy bar CLEARS" : "Watch only");
  return bits;
}

function stockBits(row, signs, clears) {
  const q = String(row.dcfQuality || "N/A").toUpperCase();
  const upside = fmtPctShort(signs.ValuationDCF_Upside ?? upsideOf(row));
  const bits = [`DCF ${q}${upside ? ` ${upside}` : ""}`];
  pushReading(bits, "CashROE", fmtPctShort(signs.CashROECurrent));
  pushReading(bits, "CFO/NI", fmtRatioShort(signs.CfoToNetIncomeCurrent), "x");
  pushReading(bits, "FCFConv", fmtRatioShort(signs.FCFConversionCurrent), "x");
  pushReading(bits, "P/E", fmtRatioShort(signs.PriceToEarningsCurrent));
  bits.push(clears ? "Buy bar CLEARS" : "Watch");
  return bits;
}

/**
 * Concise, evidence-backed thesis line citing stored metrics and buy-bar verdict.
 *
 * @param {object} row
 * @returns {string}
 */
export function formatOpportunityThesis(row) {
  if (!row || typeof row !== "object") return "";
  const signs = row.signs && typeof row.signs === "object" ? row.signs : {};
  const clears = clearsBuyQualityBar(row);
  const bits = row.type === "etf" ? etfBits(row, signs, clears) : stockBits(row, signs, clears);
  const note = cleanAnalystNote(row.oneLiner);
  const headline = `Thesis: ${bits.join(" · ")}.`;
  return note ? `${headline} ${note}` : headline;
}
