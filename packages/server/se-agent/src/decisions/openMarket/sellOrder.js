import { evaluateHoldingHealth } from "../portfolioManager.js";
import { recordPostSaleCooldown } from "../postSaleCooldown.js";
import { evaluateOrderRisk } from "../../execution/riskGate.js";
import { computeDeterministicTradeSizing } from "../../tools/brokerTools.js";
import { budgetFor, FALLBACK_EQUITY_USD, liveRiskLimits } from "./executionContext.js";

/** Caller thesis first, then the journal loader. A loader error reads as no thesis. */
export async function loadSellThesis(input, symbol) {
  if (input.thesis) return input.thesis;
  if (typeof input.loadThesis !== "function") return input.thesis ?? null;
  try {
    return await input.loadThesis(symbol);
  } catch {
    return null;
  }
}

/** Holding health with no live order book (the account was not read). */
export function offlineHealth(input, company, thesis, now) {
  return evaluateHoldingHealth({
    position: input.position,
    company,
    thesis,
    openOrders: [],
    strategy: input.riskLimits?.strategy,
    now,
  });
}

/** Broker stop price on a working STP row (`auxPrice` first, then the row's price). */
function brokerStopPrice(ord) {
  const aux = Number(ord?.auxPrice);
  if (Number.isFinite(aux) && aux > 0) return aux;
  const px = Number(ord?.stopPrice ?? ord?.price ?? ord?.limitPrice);
  return Number.isFinite(px) && px > 0 ? px : null;
}

/**
 * Raise the IBKR stop to the ratcheted level. Off unless `syncBrokerStop`
 * (`AGENT_SYNC_BROKER_STOP=true`). USD listings only: a native-currency stop is not
 * converted here. Never lowers a stop. Returns what happened for the audit row.
 */
export async function syncBrokerStop(input, { symbol, health }) {
  if (!input.syncBrokerStop || !health.stopMoved) return { synced: false, reason: "off" };
  const stopOrder = health.brokerStopOrder;
  if (!stopOrder) return { synced: false, reason: "no_broker_stop" };
  if (typeof input.broker?.modifyStopOrder !== "function") {
    return { synced: false, reason: "modify_unsupported" };
  }
  const currency = String(health.priceCurrency || stopOrder.currency || "USD").toUpperCase();
  if (currency !== "USD") return { synced: false, reason: "non_usd_stop" };
  const current = brokerStopPrice(stopOrder);
  const next = Math.round(Number(health.plannedStopLoss) * 100) / 100;
  if (!(next > 0) || (current != null && next <= current)) {
    return { synced: false, reason: "not_higher" };
  }
  try {
    await input.broker.modifyStopOrder({
      orderId: stopOrder.ibkrOrderId ?? stopOrder.orderId,
      conid: stopOrder.conid,
      buydySymbol: symbol,
      quantity: stopOrder.quantity,
      stopPrice: next,
    });
    return { synced: true, reason: "raised", from: current, to: next };
  } catch (error) {
    return {
      synced: false,
      reason: "modify_failed",
      error: error?.message || String(error),
    };
  }
}

/** Persist a ratcheted stop or a new peak price on a hold. A missed write must not fail the hold. */
export async function saveRatchetedStop(input, { symbol, health, thesis }) {
  const read = (key) => thesis?.payload?.[key] ?? thesis?.[key];
  // An exit still in flight has no open row: a write would start a bare one without its upside.
  const winnerSave = read("status") === "open" ? health.winnerSave : null;
  if (!(health.stopMoved || winnerSave) || typeof input.saveThesis !== "function") return;
  try {
    // Fields not sent keep their stored values (target, broker prices, reasons).
    await input.saveThesis({
      buydySymbol: symbol,
      side: "BUY",
      status: "open",
      ...(health.stopMoved ? { plannedStopLoss: health.plannedStopLoss } : {}),
      ...winnerSave,
      entryPrice: read("entryPrice"),
      entryAt: read("entryAt"),
    });
  } catch {
    /* a missed stop write must not turn a hold into a failure */
  }
}

/**
 * Journal the exit as sent (`invalidated` with `exitOrderAt`) and start the post-sale
 * cooldown. The thesis keeps its stop, entry, and upside: if the DAY sell expires unfilled
 * the next pass still knows the position. The close is written when a book read shows
 * the shares gone (`settleClosedTheses`). Both writes best-effort.
 */
export async function recordSellAfterFill(input, { symbol, health, now }) {
  if (typeof input.saveThesis === "function") {
    try {
      await input.saveThesis({
        buydySymbol: symbol,
        side: "SELL",
        oneLiner: health.reasonText,
        reasonCodes: health.reasons,
        status: "invalidated",
        exitOrderAt: now.toISOString(),
        exitReason: health.reasons?.[0] || null,
      });
    } catch {
      /* journal thesis update is best-effort */
    }
  }
  try {
    await recordPostSaleCooldown({
      symbol,
      soldAt: now,
      exitReason: health.reasons?.[0] || "sold",
    });
  } catch {
    /* the sale already filled; a missed cooldown file must not throw */
  }
}

/** Sized, risk-gated SELL LMT for the whole held quantity. */
/**
 * Hours after a code exit order during which no second SELL is sent for the same name.
 * Every exit is a DAY limit and no session runs this long, so after this window the first
 * order has ended and a re-send is safe. Inside it, an order book that reads empty (IBKR
 * returns an empty list right after a session re-auth) must not double the exit.
 */
export const EXIT_REORDER_HOURS = 10;

/**
 * The exit this thesis already sent, when it is younger than `EXIT_REORDER_HOURS`.
 *
 * @param {object|null} thesis journal row (`payload.exitOrderAt`, `payload.closedAt`)
 * @param {Date} now
 * @returns {{ exitOrderAt: string, ageHours: number }|null}
 */
export function recentExitOrder(thesis, now) {
  const payload = thesis?.payload || {};
  if (!payload.exitOrderAt || payload.closedAt) return null;
  const sentAt = new Date(payload.exitOrderAt).getTime();
  if (!Number.isFinite(sentAt)) return null;
  const ageHours = (now.getTime() - sentAt) / 3_600_000;
  if (ageHours < 0 || ageHours >= EXIT_REORDER_HOURS) return null;
  return {
    exitOrderAt: payload.exitOrderAt,
    ageHours: Math.round(ageHours * 10) / 10,
  };
}

export function buildSellOrder(input, { symbol, health, portfolio, now }) {
  const { account, positions, openOrders } = portfolio;
  const budget = budgetFor(portfolio, input.riskLimits);
  const sized = computeDeterministicTradeSizing(
    {
      buydySymbol: symbol,
      side: "SELL",
      limitPrice: health.limitPrice,
      referencePrice: health.referencePrice || health.limitPrice,
      thesis: health.reasonText,
    },
    account,
    positions,
    input.riskLimits || {},
    openOrders
  );
  const order = {
    ...sized.readyOrderPayload,
    isin: health.isin || null,
    priceCurrency: health.priceCurrency || "USD",
    nativeLimitPrice: health.nativeLimitPrice ?? sized.readyOrderPayload.limitPrice,
    priceValidatedByBuydy: true,
  };
  const risk = evaluateOrderRisk(
    order,
    liveRiskLimits({
      riskLimits: input.riskLimits,
      budget,
      positions,
      openOrders,
      now,
      equityUsd: budget.equityUsd ?? FALLBACK_EQUITY_USD,
    })
  );
  return { order, risk };
}
