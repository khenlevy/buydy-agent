import { finiteReading } from "../../shared/numbers.js";
import { round2 } from "../../shared/rounding.js";

/**
 * Prompt/receipt number text. Missing readings print `n/a`, never `0`.
 *
 * @param {unknown} n
 * @param {number} [digits=2]
 */
export function fmtNum(n, digits = 2) {
  const v = finiteReading(n);
  if (v == null) return "n/a";
  return Number(v.toFixed(digits)).toString();
}

/**
 * Signed percent text for a decimal ratio (`0.6` -> `+60%`).
 *
 * @param {unknown} decimal
 */
export function fmtPct(decimal) {
  const v = finiteReading(decimal);
  if (v == null) return "n/a";
  const pct = round2(v * 100);
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}
