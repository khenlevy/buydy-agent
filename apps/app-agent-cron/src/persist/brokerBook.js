import logger from "@buydy/se-logger";
import {
  computePortfolioBudget,
  finiteReading,
  loadBrokerPortfolioSnapshot,
  resolvePositionQuantity,
  resolvePositionSymbol,
} from "@buydy/se-agent";

function utcDateStamp(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

/** Broker positions with a quantity, in the stored `openPositions` shape. */
export function mapOpenPositions(positions = [], prevThesesBySymbol = {}) {
  return (Array.isArray(positions) ? positions : [])
    .filter((p) => resolvePositionQuantity(p) > 0)
    .map((p) => {
      const symbol = resolvePositionSymbol(p);
      const qty = resolvePositionQuantity(p);
      const avgCost = Number(p.avgPrice || p.avgCostPrice) || 0;
      const mkt = Number(p.marketPrice || p.avgPrice) || avgCost;
      // The contract id and currency let a later pass tell a renamed holding from a sale and
      // price that sale's fills in the contract's own currency.
      const conid = Number(p.conid);
      const currency =
        String(p.currency || "")
          .trim()
          .toUpperCase() || null;
      return {
        symbol,
        qty,
        avgCost,
        mkt,
        uPnl: finiteReading(p.unrealizedPnl),
        thesisOneLiner: prevThesesBySymbol[symbol] || null,
        sl: null,
        tp: null,
        openedAt: null,
        ...(Number.isFinite(conid) && conid > 0 ? { conid } : {}),
        ...(currency ? { currency } : {}),
      };
    });
}

/** Broker working orders in the stored `openOrders` shape; a stale snapshot keeps the stored list. */
export function mapOpenOrders(openOrders, { skipLiveBrokerSnapshot, prev }) {
  if (skipLiveBrokerSnapshot) return Array.isArray(prev.openOrders) ? prev.openOrders : [];
  return (Array.isArray(openOrders) ? openOrders : []).map((o) => ({
    ibkrOrderId: o.ibkrOrderId || o.orderId || null,
    symbol: String(o.buydySymbol || o.symbol || "").toUpperCase() || null,
    side: o.side || null,
    qty: Number(o.quantity) || null,
    lmt: Number(o.limitPrice || o.price) || null,
    status: o.status || "working",
    placedAt: o.createdAt || o.placedAt || null,
  }));
}

function emptySnapshot() {
  return { account: null, positions: [], openOrders: [] };
}

/** Positions for the book: live ones, the stored ones when the live read is stale or unproven. */
function bookPositions({ skipLiveBrokerSnapshot, account, positions, prev }) {
  const previousPositions = Array.isArray(prev.openPositions) ? prev.openPositions : [];
  if (skipLiveBrokerSnapshot) return previousPositions;
  const mapped = mapOpenPositions(positions);
  const liveEquity = Number(account?.netLiquidationUsd ?? account?.equity);
  const liveAccountOk = Number.isFinite(liveEquity) && liveEquity > 0;
  if (mapped.length === 0 && previousPositions.length > 0 && !liveAccountOk) {
    return previousPositions;
  }
  return mapped;
}

/** Budget inputs: the stored IBKR account and book stand in for a skipped live read. */
function budgetInputs({
  skipLiveBrokerSnapshot,
  account,
  positions,
  openOrders,
  prev,
  mappedPositions,
}) {
  if (skipLiveBrokerSnapshot) {
    return {
      account: { netLiquidationUsd: prev.ibkr?.equity, cash: prev.ibkr?.cash },
      positions: mappedPositions,
      openOrders: prev.openOrders || [],
      buyingPower: Number(prev.ibkr?.buyingPower),
    };
  }
  return {
    account: account || {},
    positions,
    openOrders,
    buyingPower: Number(account?.buyingPower),
  };
}

/**
 * Account, positions, and budget for this persist. A logged-out IBKR gateway is not read:
 * the stored book stands in for it.
 *
 * @param {{ broker?: object, ibkrReady: boolean, prev: object, limits: object }} input
 */
export async function loadPersistBook({ broker, ibkrReady, prev, limits }) {
  const brokerIsIbkr = String(broker?.kind || "").startsWith("ibkr-");
  const skipLiveBrokerSnapshot = brokerIsIbkr && !ibkrReady;
  const { account, positions, openOrders } =
    broker && !skipLiveBrokerSnapshot ? await loadBrokerPortfolioSnapshot(broker) : emptySnapshot();
  const live = { skipLiveBrokerSnapshot, account, positions, openOrders, prev };
  const mappedPositions = bookPositions(live);
  const inputs = budgetInputs({ ...live, mappedPositions });
  const budgetSnap = computePortfolioBudget({
    account: inputs.account,
    positions: inputs.positions,
    openOrders: inputs.openOrders,
    riskLimits: limits,
    fallbackEquityUsd: null,
  });
  return {
    skipLiveBrokerSnapshot,
    account,
    openOrders,
    mappedPositions,
    cash: budgetSnap.cashUsd ?? Number.NaN,
    equity: budgetSnap.equityUsd,
    buyingPower: inputs.buyingPower,
    deployedPct: budgetSnap.deployedPct ?? 0,
  };
}

/**
 * Day-start and peak equity for the halt. A broker switch restarts both at the current equity.
 *
 * @param {{ prev: object, bookKind: string|null, equity: number }} input
 */
export function equityMarks({ prev, bookKind, equity }) {
  const utcDay = utcDateStamp();
  const bookChanged = Boolean(bookKind) && prev.brokerKind !== bookKind;
  const finiteEquity = Number.isFinite(equity) ? equity : 0;
  if (bookChanged) {
    return { utcDay, bookChanged, dayStartEquityUsd: equity, peakEquityUsd: finiteEquity };
  }
  const sameDayStart =
    prev.utcDay?.date === utcDay && Number.isFinite(Number(prev.utcDay.startEquityUsd));
  return {
    utcDay,
    bookChanged,
    dayStartEquityUsd: sameDayStart ? Number(prev.utcDay.startEquityUsd) : equity,
    peakEquityUsd: Math.max(Number(prev.peakEquityUsd) || 0, finiteEquity),
  };
}

/**
 * Broker fills, or [] when the snapshot was skipped or the broker has none. A failed read is
 * logged and also yields []: the pass goes on with its closes unpriced, never invented.
 *
 * @param {object} broker
 * @param {boolean} skipLiveBrokerSnapshot
 * @param {{ currencyByConid?: Map<number, string> }} [opts] contract currencies for the fills
 */
export async function loadFills(broker, skipLiveBrokerSnapshot, opts = {}) {
  if (skipLiveBrokerSnapshot) return [];
  if (typeof broker?.listFills !== "function") return [];
  try {
    return await broker.listFills(opts);
  } catch (error) {
    logger.warn("broker fills unreadable; this pass's closes stay unpriced", {
      action: "brokerFillsUnreadable",
      reason: "fills_read_failed",
      error: error?.message || String(error),
    });
    return [];
  }
}

/**
 * IBKR contract id → currency from every stored or live position that carries both, so a
 * sold position's fills are priced in the currency IBKR reported for that contract.
 *
 * @param {...Array<object>} positionLists
 * @returns {Map<number, string>}
 */
export function positionCurrenciesByConid(...positionLists) {
  const byConid = new Map();
  for (const rows of positionLists) {
    for (const row of Array.isArray(rows) ? rows : []) {
      const conid = Number(row?.conid);
      const currency = String(row?.currency || "")
        .trim()
        .toUpperCase();
      if (Number.isFinite(conid) && conid > 0 && currency) byConid.set(conid, currency);
    }
  }
  return byConid;
}
