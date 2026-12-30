import { DEFAULT_LIMITS } from "./limits.js";

function utcDayEndIso() {
  const d = new Date();
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0)
  ).toISOString();
}

function halt(reason, drawdownPct, dailyLossUsd, until = null) {
  return { active: true, reason, until, drawdownPct, dailyLossUsd };
}

function drawdownPctOf(equity, peak) {
  return Number.isFinite(equity) && equity > 0 && Number.isFinite(peak) && peak > 0 && equity < peak
    ? ((peak - equity) / peak) * 100
    : 0;
}

function dailyLossUsdOf(equity, dayStart) {
  return Number.isFinite(equity) && Number.isFinite(dayStart) && dayStart > 0 && equity < dayStart
    ? dayStart - equity
    : 0;
}

/** The USD limit and the percent-of-day-start limit; either one set and reached halts new buys. */
function dailyLossReached(dailyLossUsd, dayStart, limits) {
  if (limits.maxDailyLossUsd > 0 && dailyLossUsd >= limits.maxDailyLossUsd) return true;
  return (
    limits.maxDailyLossPct > 0 &&
    dayStart > 0 &&
    (dailyLossUsd / dayStart) * 100 >= limits.maxDailyLossPct
  );
}

/**
 * Effective deploy cap and whether the configured cap (not the cash floor) binds.
 * The reported halt reason is `max_deployed` only when the configured cap is tighter.
 */
function deployCap(merged) {
  const reserveFloorPct = Number(merged.reservedCashPct) || 0;
  const deployCapFromReserve = reserveFloorPct > 0 ? 100 - reserveFloorPct : 100;
  const configured = Number(merged.maxDeployedPct);
  const configuredDeployCap =
    Number.isFinite(configured) && configured > 0 ? configured : deployCapFromReserve;
  return {
    maxDeployedPct: Math.min(deployCapFromReserve, configuredDeployCap),
    reason: configuredDeployCap < deployCapFromReserve ? "max_deployed" : "reserved_cash",
  };
}

/**
 * Portfolio-level halt (new buys only). Reviews and sells are still allowed.
 *
 * @param {{
 *   equityUsd?: number,
 *   peakEquityUsd?: number,
 *   dayStartEquityUsd?: number,
 *   positionCount?: number,
 *   deployedPct?: number,
 *   ibkrReady?: boolean,
 * }} snapshot
 * @param {Object} [limits]
 * @returns {{ active: boolean, reason: string, until: string|null, drawdownPct: number|null, dailyLossUsd: number|null }}
 */
export function evaluatePortfolioHalt(snapshot = {}, limits = {}) {
  const merged = { ...DEFAULT_LIMITS, ...limits };
  if (snapshot.ibkrReady === false) return halt("ibkr_expired", null, null);

  const equity = Number(snapshot.equityUsd);
  const positionCount = Number(snapshot.positionCount) || 0;
  const deployedPct = Number(snapshot.deployedPct);
  const drawdownPct = drawdownPctOf(equity, Number(snapshot.peakEquityUsd));
  const dayStart = Number(snapshot.dayStartEquityUsd);
  const dailyLossUsd = dailyLossUsdOf(equity, dayStart);

  if (merged.maxDrawdownPct > 0 && drawdownPct >= merged.maxDrawdownPct) {
    return halt("drawdown", drawdownPct, dailyLossUsd);
  }
  if (dailyLossReached(dailyLossUsd, dayStart, merged)) {
    return halt("daily_loss", drawdownPct, dailyLossUsd, utcDayEndIso());
  }
  if (merged.maxOpenPositions > 0 && positionCount >= merged.maxOpenPositions) {
    return halt("max_positions", drawdownPct, dailyLossUsd);
  }
  const cap = deployCap(merged);
  if (Number.isFinite(deployedPct) && deployedPct >= cap.maxDeployedPct) {
    return halt(cap.reason, drawdownPct, dailyLossUsd);
  }
  return {
    active: false,
    reason: "none",
    until: null,
    drawdownPct,
    dailyLossUsd,
  };
}
