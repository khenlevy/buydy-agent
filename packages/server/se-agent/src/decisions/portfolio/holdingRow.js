import { resolvePositionQuantity, resolvePositionSymbol } from "./positionReadings.js";

function finite(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * One held name for the portfolio table. Every column is read from the broker row the
 * book already stores. A missing figure stays null.
 *
 * @param {object} [row]
 * @param {number|null} [netLiquidationUsd]
 */
export function holdingRow(row, netLiquidationUsd = null) {
  const quantity = resolvePositionQuantity(row);
  const avg = finite(row?.avgPrice ?? row?.avgCost ?? row?.avgCostPrice ?? row?.avg);
  const last = finite(row?.marketPrice ?? row?.last ?? row?.mkt);
  const marketValue = finite(row?.marketValueUsd ?? row?.marketValue);
  const unrealized = finite(row?.unrealizedPnl ?? row?.uPnl);
  const realized = finite(row?.realizedPnl);
  const cost = finite(row?.costBasis) ?? (avg != null && quantity > 0 ? avg * quantity : null);
  const net = finite(netLiquidationUsd);
  return {
    instrument: resolvePositionSymbol(row),
    marketValue,
    position: quantity > 0 ? quantity : null,
    changePct: finite(row?.changePct),
    dailyPnl: finite(row?.dailyPnl),
    unrealizedPnlPct: unrealized != null && cost ? unrealized / cost : null,
    unrealizedPnl: unrealized,
    realizedPnl: realized,
    costBasis: cost,
    avgPrice: avg,
    last,
    dividendYieldPct: finite(row?.dividendYieldPct),
    dividendSince: row?.dividendSince || null,
    dividendAmount: finite(row?.dividendAmount),
    netLiqPct: marketValue != null && net ? marketValue / net : null,
  };
}
