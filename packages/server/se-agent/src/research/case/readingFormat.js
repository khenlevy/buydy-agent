import { finiteReading } from "../../shared/numbers.js";
import { round2 } from "../../shared/rounding.js";

/** A decimal ratio as a percent with one decimal place, as a number: 0.6234 -> 62.3. */
export function pctTenths(value) {
  return Math.round(value * 1000) / 10;
}

/** A stored reading for a prompt line: two decimals past 1000, four below. */
export function fmtDisplayReading(value) {
  const n = finiteReading(value);
  if (n == null) return "";
  if (Math.abs(n) >= 1000) return String(round2(n));
  return String(Number(n.toFixed(4)));
}

export function formatRatio(value) {
  return Number.isFinite(value) ? Number(value).toFixed(2) : "null";
}

export function formatCashPct(value) {
  return Number.isFinite(value) ? `${pctTenths(value).toFixed(1)}%` : "null";
}

/** " quality=X" / " upside=Y%" tags for a DCF finding, empty when absent. */
export function dcfTags(dcf) {
  const quality = dcf?.quality ? ` quality=${dcf.quality}` : "";
  const value = finiteReading(dcf?.value);
  const upside = value != null ? ` upside=${pctTenths(value)}%` : "";
  return { quality, upside };
}
