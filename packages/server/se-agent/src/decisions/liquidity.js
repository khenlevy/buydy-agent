import { minimumOrderExceedsSeat } from "./boardLot.js";
import { checkResult, ENTRY_DEFAULTS } from "./entryDefaults.js";

/**
 * An order against the name's 20-day dollar volume. Without a stored volume the answer is
 * `liquidity_unknown` whatever the company's size: a secondary listing of a very large company
 * can trade nothing (E57.F, B.SW, 2026-12-17). Only buys ask; a held name is never sold for it.
 *
 * @param {{ notionalUsd?: number|null, averageDailyDollarVolume20Usd?: number|null, maxAdvPct?: number }} input
 */
export function evaluateLiquidity(input = {}) {
  const notional = Number(input.notionalUsd);
  const adv = Number(input.averageDailyDollarVolume20Usd);
  const maxAdvPct = Number(input.maxAdvPct) || ENTRY_DEFAULTS.maxAdvPct;
  const reasons = [];

  if (!Number.isFinite(notional) || notional <= 0 || !Number.isFinite(adv) || adv <= 0) {
    reasons.push("liquidity_unknown");
    return checkResult(reasons, {
      notionalUsd: Number.isFinite(notional) ? notional : null,
      averageDailyDollarVolume20Usd: Number.isFinite(adv) ? adv : null,
      advPct: null,
    });
  }

  const advPct = (notional / adv) * 100;
  if (advPct > maxAdvPct) reasons.push("liquidity_exceeded");

  return checkResult(reasons, {
    notionalUsd: notional,
    averageDailyDollarVolume20Usd: adv,
    advPct,
    maxAdvPct,
  });
}

/**
 * Order-time liquidity rule at the live seat size, plus one share versus that seat.
 * An unstamped row, an ETF, or a missing seat size is left alone. A missing price
 * does not reject. The broker lot is not known here and is not invented.
 *
 * @param {object} row
 * @param {number|null|undefined} seatUsd
 * @returns {{ ok: boolean, reason: string|null }}
 */
export function passesSeatLiquidityGate(row, seatUsd) {
  if (!row || row.type === "etf" || row.liquidityStamped !== true) {
    return { ok: true, reason: null };
  }
  const seat = Number(seatUsd);
  if (!(seat > 0)) return { ok: true, reason: null };
  if (minimumOrderExceedsSeat({ priceUsd: row.priceUsd, lotShares: 1, seatUsd: seat })) {
    return { ok: false, reason: "EXCEEDS_LOT_BUDGET" };
  }
  const check = evaluateLiquidity({
    notionalUsd: seat,
    averageDailyDollarVolume20Usd: row.averageDailyDollarVolume20Usd,
  });
  if (!check.ok) return { ok: false, reason: check.reasons[0] || "liquidity_unknown" };
  return { ok: true, reason: null };
}
