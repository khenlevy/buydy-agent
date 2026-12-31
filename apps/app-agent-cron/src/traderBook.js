import { resolvePositionQuantity, resolvePositionSymbol } from "@buydy/se-agent";

function finite(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * First finite average on a broker row or an already mapped book row.
 *
 * @param {object} [row]
 */
export function finiteAvg(row) {
  for (const value of [row?.avgCostPrice, row?.avgPrice, row?.avg, row?.avgCost]) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * @param {object} [row]
 */
export function mapBrokerPosition(row) {
  const symbol = resolvePositionSymbol(row);
  const qty = resolvePositionQuantity(row);
  if (!symbol || qty <= 0) return null;
  const avg = finiteAvg(row);
  const last = finite(row.marketPrice ?? row.mkt);
  const marketValue = finite(row.marketValueUsd ?? row.marketValue);
  const unrealizedPnl = finite(row.unrealizedPnl ?? row.uPnl);
  const realizedPnl = finite(row.realizedPnl);
  const conid = finite(row.conid);
  return {
    symbol,
    ...(conid != null ? { conid } : {}),
    qty,
    avg,
    ...(last != null ? { last } : {}),
    ...(marketValue != null ? { marketValue } : {}),
    ...(unrealizedPnl != null ? { unrealizedPnl } : {}),
    ...(realizedPnl != null ? { realizedPnl } : {}),
  };
}

/**
 * @param {object} [row]
 */
export function mapBrokerOrder(row) {
  const limit = Number(row?.limitPrice ?? row?.price ?? row?.limit);
  return {
    symbol: resolvePositionSymbol(row),
    side: row?.side || null,
    qty: resolvePositionQuantity(row),
    limit: Number.isFinite(limit) ? limit : null,
    status: row?.status || "working",
  };
}

/**
 * Positions and the first eight orders, plus the symbol lists those rows imply.
 *
 * @param {object[]} [positions]
 * @param {object[]} [orders]
 */
export function mapBrokerBook(positions, orders) {
  const mappedPositions = (Array.isArray(positions) ? positions : [])
    .map(mapBrokerPosition)
    .filter(Boolean);
  const mappedOrders = (Array.isArray(orders) ? orders : [])
    .map(mapBrokerOrder)
    .filter((row) => row.symbol)
    .slice(0, 8);
  const heldSymbols = [...new Set(mappedPositions.map((row) => row.symbol))];
  const workingSymbols = [
    ...new Set(
      mappedOrders
        .filter((row) => String(row.side || "").toUpperCase() === "BUY")
        .map((row) => row.symbol)
    ),
  ];
  return {
    positions: mappedPositions,
    orders: mappedOrders,
    heldSymbols,
    workingSymbols,
  };
}

/**
 * @param {object[]|undefined} positions
 */
export function storedPositionCount(positions) {
  return (Array.isArray(positions) ? positions : []).filter(
    (row) => resolvePositionQuantity(row) > 0
  ).length;
}

/**
 * Keep a live read when it has holdings, when this read proved the account,
 * or when the saved book was already empty. An empty read with no equity
 * leaves the saved book alone.
 *
 * @param {{ positions?: object[]|null, equityUsd?: number|null, storedPositionCount?: number }} input
 */
export function acceptLiveBook(input = {}) {
  if (!Array.isArray(input.positions)) return false;
  const liveHasHoldings = input.positions.some((row) => resolvePositionQuantity(row) > 0);
  const equity = Number(input.equityUsd);
  const accountReadOk = Number.isFinite(equity) && equity > 0;
  return liveHasHoldings || accountReadOk || (Number(input.storedPositionCount) || 0) === 0;
}

/**
 * @param {Iterable<string>} [held]
 * @param {Iterable<string>} [working]
 */
export function occupiedSymbols(held = [], working = []) {
  return new Set(
    [...held, ...working].map((symbol) => String(symbol || "").toUpperCase()).filter(Boolean)
  );
}

/**
 * One book write. Drops occupied names from candidates and clears readiness
 * when that name is occupied. Pass `limit` to keep the top scores only.
 *
 * @param {object} current
 * @param {{ positions?: object[], orders?: object[], candidates?: object[], occupied?: Set<string>|string[], limit?: number|null }} [input]
 */
export function bookWithOccupied(current, input = {}) {
  const occupiedSet =
    input.occupied instanceof Set ? input.occupied : occupiedSymbols(input.occupied || []);
  const source = Array.isArray(input.candidates) ? input.candidates : current?.candidates || [];
  let candidates = source.filter((row) => {
    const symbol = String(row?.symbol || "").toUpperCase();
    return symbol && !occupiedSet.has(symbol);
  });
  if (input.limit != null) {
    candidates = candidates
      .map((row) => ({
        symbol: String(row.symbol || "").toUpperCase(),
        score: Number(row.score) || 0,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, input.limit);
  }
  const readinessSymbol = String(current?.readiness?.symbol || "").toUpperCase();
  const readiness =
    readinessSymbol && occupiedSet.has(readinessSymbol) ? null : current?.readiness || null;
  const next = { ...current, candidates, readiness };
  if (input.positions !== undefined) next.positions = input.positions;
  if (input.orders !== undefined) next.orders = input.orders;
  if (input.account) next.account = input.account;
  return next;
}
