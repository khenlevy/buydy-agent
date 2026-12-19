import { localAmountToUsd } from "@buydy/se-ibkr";
import { finitePositive, finiteReading } from "../../shared/numbers.js";
import { round2 } from "../../shared/rounding.js";
import { upperText } from "../../shared/text.js";
import {
  resolvePositionQuantity,
  resolvePositionSymbol,
  resolvePositionValueUsd,
} from "./positionReadings.js";

/**
 * Budget-local defaults used when `riskLimits` omits a value. Note: the cash floor
 * (25%) and deploy target (75%) differ from `riskGate` DEFAULT_LIMITS (13.75% / 86.25%).
 * Callers normally pass env-resolved limits, so these only apply to a bare `{}`.
 */
const BUDGET_DEFAULTS = Object.freeze({
  tranchePct: 5,
  reservedCashPct: 25,
  maxDeployedPct: 75,
  maxPositionWeightPct: 10,
  maxAllocationCapPct: 20,
  minMaxNotionalUsd: 150_000,
  cashUseRatio: 0.95,
});

/** Shape returned when no equity can be read. Arrays are fresh per call. */
function unavailableBudget() {
  return {
    equityUsd: null,
    cashUsd: null,
    deployedUsd: 0,
    deployedPct: null,
    workingBuyUsd: 0,
    reservedCashPct: 13.75,
    reservedCashUsd: 0,
    maxDeployedPct: 86.25,
    maxDeployedUsd: 0,
    remainingDeployableUsd: 0,
    hardTradeCeilingUsd: 0,
    nextTradeCapUsd: 0,
    tranchePct: 5,
    positionCount: 0,
    workingBuyCount: 0,
    maxOpenPositions: 0,
    positionSlotsRemaining: 0,
    heldSymbols: [],
    workingBuySymbols: [],
    workingSellSymbols: [],
    canOpenNewPosition: false,
    blockReason: "account_unavailable",
  };
}

function pctInRange(raw, isValid, fallback) {
  const value = finiteReading(raw);
  return value != null && isValid(value) ? value : fallback;
}

function resolveEquityUsd(account, riskLimits, fallbackEquityUsd) {
  return (
    finitePositive(account.netLiquidationUsd ?? account.equity) ??
    finitePositive(account.cash) ??
    finitePositive(account.startingCashUsd) ??
    finitePositive(riskLimits.accountEquityUsd) ??
    fallbackEquityUsd
  );
}

function uniqueSymbols(rows) {
  return [...new Set(rows.map(resolvePositionSymbol).filter(Boolean))];
}

function resolveHeld(positions, equityUsd, rawCash) {
  const heldPositions = (Array.isArray(positions) ? positions : []).filter(
    (p) => resolvePositionQuantity(p) > 0
  );
  const deployedUsd = resolveDeployed(heldPositions, equityUsd, rawCash);
  return {
    heldPositions,
    heldSymbols: uniqueSymbols(heldPositions),
    deployedUsd,
    deployedPct: equityUsd > 0 ? round2((deployedUsd / equityUsd) * 100) : 0,
  };
}

/** Position value, or the book (equity − cash) when position values overshoot equity. */
function resolveDeployed(heldPositions, equityUsd, rawCash) {
  const positionDeployedUsd = round2(
    heldPositions.reduce((sum, pos) => sum + resolvePositionValueUsd(pos), 0)
  );
  const bookDeployedUsd =
    equityUsd > 0 && rawCash != null && rawCash >= 0
      ? round2(Math.max(0, equityUsd - rawCash))
      : null;
  return bookDeployedUsd != null && positionDeployedUsd > equityUsd
    ? bookDeployedUsd
    : positionDeployedUsd;
}

function workingOrderUsd(ord) {
  const orderCurrency = upperText(ord.currency || ord.priceCurrency);
  const usdPx = finitePositive(ord.usdLimitPrice);
  const localPx = finitePositive(ord.limitPrice ?? ord.price ?? ord.lmt);
  const converted =
    usdPx ??
    localAmountToUsd(localPx, orderCurrency || "USD", ord.fxToUsd) ??
    (!orderCurrency || orderCurrency === "USD" ? localPx : null);
  return {
    converted,
    foreign: Boolean(orderCurrency) && orderCurrency !== "USD",
  };
}

/**
 * Working BUY notional in USD. A foreign order with no FX reserves one tranche
 * instead of counting as zero.
 */
function workingBuyNotionalUsd(workingBuys, equityUsd, tranchePct) {
  let unpricedWorkingBuys = 0;
  const pricedWorkingBuyUsd = round2(
    workingBuys.reduce((sum, ord) => {
      const qty = resolvePositionQuantity(ord);
      const { converted, foreign } = workingOrderUsd(ord);
      if (converted == null) {
        if (foreign) unpricedWorkingBuys += 1;
        return sum;
      }
      return sum + qty * converted;
    }, 0)
  );
  const unpricedReserveUsd = round2(unpricedWorkingBuys * equityUsd * (tranchePct / 100));
  return round2(pricedWorkingBuyUsd + unpricedReserveUsd);
}

function resolveOrderBook(openOrders, equityUsd, tranchePct) {
  const orders = Array.isArray(openOrders) ? openOrders : [];
  const workingBuys = orders.filter((o) => upperText(o?.side) === "BUY");
  const workingSells = orders.filter((o) => upperText(o?.side) === "SELL");
  return {
    workingBuySymbols: uniqueSymbols(workingBuys),
    workingSellSymbols: uniqueSymbols(workingSells),
    workingBuyUsd: workingBuyNotionalUsd(workingBuys, equityUsd, tranchePct),
  };
}

/** Room under the cash floor, the deploy target, and free cash. */
function resolveDeployRoom({ equityUsd, cashUsd, deployedUsd, workingBuyUsd, riskLimits }) {
  /** Cash floor default 25%. Explicit 0 disables the floor. */
  const reservedCashPct = pctInRange(
    riskLimits.reservedCashPct,
    (v) => v >= 0 && v < 100,
    BUDGET_DEFAULTS.reservedCashPct
  );
  const reservedCashUsd = round2(equityUsd * (reservedCashPct / 100));
  const maxDeployedByReserveUsd =
    reservedCashPct > 0 ? Math.max(0, equityUsd - reservedCashUsd) : equityUsd;
  const remainingByReserveUsd =
    reservedCashPct > 0
      ? Math.max(0, maxDeployedByReserveUsd - deployedUsd - workingBuyUsd)
      : Math.max(0, cashUsd - workingBuyUsd);
  const availableCashAfterWorkingUsd = Math.max(0, cashUsd - workingBuyUsd);

  /** Deploy until the cash floor. Default target when unset is 75% of equity. */
  const maxDeployedPct = pctInRange(
    riskLimits.maxDeployedPct,
    (v) => v > 0 && v <= 100,
    BUDGET_DEFAULTS.maxDeployedPct
  );
  const maxDeployedUsd = round2(equityUsd * (maxDeployedPct / 100));
  const remainingByDeployTargetUsd = Math.max(0, maxDeployedUsd - deployedUsd - workingBuyUsd);

  return {
    reservedCashPct,
    reservedCashUsd,
    remainingByReserveUsd,
    availableCashAfterWorkingUsd,
    maxDeployedPct,
    maxDeployedUsd,
    remainingByDeployTargetUsd,
    remainingDeployableUsd: round2(
      Math.min(remainingByReserveUsd, remainingByDeployTargetUsd, availableCashAfterWorkingUsd)
    ),
  };
}

function resolvePositionSlots(riskLimits, positionCount, newWorkingBuyCount) {
  const maxOpenPositions = finitePositive(riskLimits.maxOpenPositions)
    ? Math.floor(Number(riskLimits.maxOpenPositions))
    : 0;
  const positionSlotsRemaining =
    maxOpenPositions > 0
      ? Math.max(0, maxOpenPositions - positionCount - newWorkingBuyCount)
      : null;
  return { maxOpenPositions, positionSlotsRemaining };
}

function resolveTradeCaps({ equityUsd, riskLimits, tranchePct, room }) {
  const maxAllocationPct = Math.min(
    finitePositive(riskLimits.maxPositionWeightPct) || BUDGET_DEFAULTS.maxPositionWeightPct,
    BUDGET_DEFAULTS.maxAllocationCapPct
  );
  const trancheCapUsd = round2(equityUsd * (tranchePct / 100));
  const maxNotionalUsd =
    finitePositive(riskLimits.maxNotionalUsd) ||
    Math.max(BUDGET_DEFAULTS.minMaxNotionalUsd, trancheCapUsd);
  const hardTradeCeilingUsd = round2(
    Math.max(
      0,
      Math.min(
        maxNotionalUsd,
        equityUsd * (maxAllocationPct / 100),
        room.availableCashAfterWorkingUsd * BUDGET_DEFAULTS.cashUseRatio,
        room.remainingDeployableUsd
      )
    )
  );
  const nextTradeCapUsd = round2(
    Math.min(hardTradeCeilingUsd, trancheCapUsd > 0 ? trancheCapUsd : hardTradeCeilingUsd)
  );
  return { hardTradeCeilingUsd, nextTradeCapUsd };
}

/** First block in priority order, or null when a new position may open. */
function resolveBlockReason({ riskLimits, positionSlotsRemaining, room, hardTradeCeilingUsd }) {
  if (riskLimits.haltActive) return "new_buys_halted";
  if (positionSlotsRemaining !== null && positionSlotsRemaining <= 0) {
    return "max_open_positions_exceeded";
  }
  if (room.reservedCashPct > 0 && room.remainingByReserveUsd <= 0) return "reserved_cash_exceeded";
  if (room.remainingByDeployTargetUsd <= 0) return "max_deployed_exceeded";
  if (hardTradeCeilingUsd <= 0) return "insufficient_cash";
  return null;
}

/**
 * Deterministic portfolio budget & slot tracker across cash, deployed positions,
 * working BUY orders, and reserved-cash / position-count ceilings.
 *
 * @param {{
 *   account?: object,
 *   positions?: Array<object>,
 *   openOrders?: Array<object>,
 *   riskLimits?: object,
 *   fallbackEquityUsd?: number|null,
 * }} [input]
 */
export function computePortfolioBudget(input = {}) {
  const {
    account = {},
    positions = [],
    openOrders = [],
    riskLimits = {},
    fallbackEquityUsd = 100_000,
  } = input;

  const equityUsd = resolveEquityUsd(account, riskLimits, fallbackEquityUsd);
  if (equityUsd == null) {
    return unavailableBudget();
  }

  const rawCash = finiteReading(account.cash);
  const cashUsd = rawCash != null && rawCash >= 0 ? rawCash : equityUsd;
  const { heldPositions, heldSymbols, deployedUsd, deployedPct } = resolveHeld(
    positions,
    equityUsd,
    rawCash
  );

  const tranchePct = pctInRange(
    riskLimits.firstAddPct,
    (v) => v > 0 && v <= 20,
    BUDGET_DEFAULTS.tranchePct
  );
  const book = resolveOrderBook(openOrders, equityUsd, tranchePct);
  const { workingBuyUsd } = book;
  const room = resolveDeployRoom({
    equityUsd,
    cashUsd,
    deployedUsd,
    workingBuyUsd,
    riskLimits,
  });

  const positionCount = heldPositions.length;
  const newWorkingBuyCount = book.workingBuySymbols.filter((s) => !heldSymbols.includes(s)).length;
  const slots = resolvePositionSlots(riskLimits, positionCount, newWorkingBuyCount);
  const caps = resolveTradeCaps({ equityUsd, riskLimits, tranchePct, room });
  const blockReason = resolveBlockReason({
    riskLimits,
    positionSlotsRemaining: slots.positionSlotsRemaining,
    room,
    hardTradeCeilingUsd: caps.hardTradeCeilingUsd,
  });

  return {
    equityUsd: round2(equityUsd),
    cashUsd: round2(cashUsd),
    deployedUsd,
    deployedPct,
    workingBuyUsd,
    reservedCashPct: room.reservedCashPct,
    reservedCashUsd: room.reservedCashUsd,
    maxDeployedPct: room.maxDeployedPct,
    maxDeployedUsd: room.maxDeployedUsd,
    remainingDeployableUsd: room.remainingDeployableUsd,
    hardTradeCeilingUsd: caps.hardTradeCeilingUsd,
    nextTradeCapUsd: caps.nextTradeCapUsd,
    tranchePct,
    positionCount,
    workingBuyCount: newWorkingBuyCount,
    maxOpenPositions: slots.maxOpenPositions,
    positionSlotsRemaining: slots.positionSlotsRemaining,
    heldSymbols,
    workingBuySymbols: book.workingBuySymbols,
    workingSellSymbols: book.workingSellSymbols,
    canOpenNewPosition: blockReason === null,
    blockReason,
  };
}
