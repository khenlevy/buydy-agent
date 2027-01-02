import fs from "node:fs";
import path from "node:path";
import { getAgentStateDb } from "../store/agentStateDb.js";
import { getAuthPrincipal } from "@buydy/se-request-context";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { evaluateOrderRisk } from "./riskGate.js";

export const AGENT_PAPER_TRADES_COLLECTION = "agent_paper_trades";

/**
 * Pure portfolio math shared across Mongo, local file, and in-memory paper ledgers.
 *
 * @param {Array<Object>} fills
 * @param {number} startingCashUsd
 */
export function computePaperAccountState(fills = [], startingCashUsd = 100_000) {
  let cash = startingCashUsd;
  const bySymbol = new Map();

  for (const fill of fills) {
    if (!fill || fill.status !== "filled") continue;
    const qty = Number(fill.quantity) || 0;
    const price = Number(fill.limitPrice) || 0;
    const notional = qty * price;
    cash += fill.side === "SELL" ? notional : -notional;

    const key = String(fill.buydySymbol || "").toUpperCase();
    if (!key) continue;
    const prev = bySymbol.get(key) || {
      buydySymbol: key,
      quantity: 0,
      totalCostUsd: 0,
      avgCostPrice: 0,
    };

    if (fill.side === "BUY") {
      prev.totalCostUsd += notional;
      prev.quantity += qty;
      prev.avgCostPrice = prev.quantity > 0 ? prev.totalCostUsd / prev.quantity : 0;
    } else if (fill.side === "SELL") {
      prev.quantity -= qty;
      prev.totalCostUsd = Math.max(prev.quantity * prev.avgCostPrice, 0);
    }

    bySymbol.set(key, prev);
  }

  const positions = [...bySymbol.values()].filter((row) => row.quantity > 0);
  return {
    cash,
    startingCashUsd,
    fillCount: fills.length,
    positions,
  };
}

/** The symbol's filled rows with a positive size and USD price, in fill order. */
function pricedFillsOf(fills, key) {
  const own = [];
  for (const fill of fills) {
    if (!fill || fill.status !== "filled") continue;
    if (
      String(fill.buydySymbol || "")
        .trim()
        .toUpperCase() !== key
    ) {
      continue;
    }
    const q = Number(fill.quantity) || 0;
    const price = Number(fill.limitPrice) || 0;
    if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(price) || price <= 0) continue;
    own.push({ side: fill.side, q, price });
  }
  return own;
}

/** Cost from the BUY fills, sold down by the SELL fills after them. Null unless fully closed. */
function closeFromFills(own) {
  let qty = 0;
  let avgCostPrice = 0;
  let totalCostUsd = 0;
  let realized = 0;
  let soldQty = 0;
  let proceeds = 0;
  for (const { side, q, price } of own) {
    if (side === "BUY") {
      totalCostUsd += q * price;
      qty += q;
      avgCostPrice = qty > 0 ? totalCostUsd / qty : 0;
    } else if (side === "SELL") {
      if (qty <= 0) continue;
      const sold = Math.min(q, qty);
      realized += sold * price - sold * avgCostPrice;
      soldQty += sold;
      proceeds += sold * price;
      qty -= sold;
      totalCostUsd = Math.max(qty * avgCostPrice, 0);
    }
  }
  if (soldQty <= 0 || qty > 0) return null;
  return {
    realizedPnlUsd: realized,
    exitPriceUsd: proceeds / soldQty,
    soldQty,
    costBasisUsd: proceeds - realized,
    costBasis: "fills",
  };
}

/**
 * Cost from the position the broker reported before the sale (its quantity and USD average
 * cost), sold by the SELL fills. The sale must cover that quantity: a partial one is not a
 * close, and a larger one means a buy this pass did not see.
 */
function closeFromStoredPosition(own, storedPosition) {
  const basisQty = Number(storedPosition?.qty);
  const avgCostUsd = Number(storedPosition?.avgCostUsd);
  if (!(basisQty > 0) || !(avgCostUsd > 0)) return null;
  let soldQty = 0;
  let proceeds = 0;
  for (const { side, q, price } of own) {
    if (side !== "SELL") continue;
    soldQty += q;
    proceeds += q * price;
  }
  if (soldQty <= 0 || Math.abs(soldQty - basisQty) > 1e-6 * Math.max(1, basisQty)) return null;
  return {
    realizedPnlUsd: proceeds - soldQty * avgCostUsd,
    exitPriceUsd: proceeds / soldQty,
    soldQty,
    costBasisUsd: soldQty * avgCostUsd,
    costBasis: "stored_position",
  };
}

/**
 * A fully closed symbol's realized P&L in USD, from its fills. The cost is the BUY fills when
 * the fill window holds them, else the position the broker reported before the sale
 * (`storedPosition`), so a buy older than the broker's fill window still verifies. Null when
 * no SELL is there, the sale does not close the position, or a price is missing: a close is
 * never priced by guesswork.
 *
 * @param {Array<Object>} fills
 * @param {string} symbol
 * @param {{ qty?: number, avgCostUsd?: number }|null} [storedPosition]
 * @returns {{ realizedPnlUsd: number, exitPriceUsd: number, soldQty: number, costBasisUsd: number, costBasis: "fills"|"stored_position" }|null}
 */
export function verifiedClose(fills = [], symbol, storedPosition = null) {
  const key = String(symbol || "")
    .trim()
    .toUpperCase();
  if (!key) return null;
  const own = pricedFillsOf(fills, key);
  if (own.some((fill) => fill.side === "BUY")) return closeFromFills(own);
  return closeFromStoredPosition(own, storedPosition);
}

/**
 * Realized P&L of `verifiedClose`, or null.
 *
 * @param {Array<Object>} fills
 * @param {string} symbol
 * @param {{ qty?: number, avgCostUsd?: number }|null} [storedPosition]
 * @returns {number|null}
 */
export function computeVerifiedClosePnl(fills = [], symbol, storedPosition = null) {
  return verifiedClose(fills, symbol, storedPosition)?.realizedPnlUsd ?? null;
}

function createFillsStore({ storeType, getDb, ledgerFilePath, ownerUserId }) {
  if (storeType === "mongo") {
    return {
      async listFills() {
        const db = await getDb();
        return db
          .collection(AGENT_PAPER_TRADES_COLLECTION)
          .find({ userId: ownerUserId, status: "filled" })
          .sort({ createdAt: 1 })
          .toArray();
      },
      async insertFill(doc) {
        const db = await getDb();
        const inserted = await db.collection(AGENT_PAPER_TRADES_COLLECTION).insertOne(doc);
        return { ...doc, _id: String(inserted.insertedId) };
      },
    };
  }

  /** @type {Array<Object>} */
  let memoryFills = [];
  if (storeType === "file" && ledgerFilePath && fs.existsSync(ledgerFilePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ledgerFilePath, "utf8"));
      if (Array.isArray(parsed)) memoryFills = parsed;
    } catch {
      memoryFills = [];
    }
  }

  function persistFile() {
    if (storeType !== "file" || !ledgerFilePath) return;
    fs.mkdirSync(path.dirname(ledgerFilePath), { recursive: true });
    fs.writeFileSync(ledgerFilePath, JSON.stringify(memoryFills, null, 2), "utf8");
  }

  return {
    async listFills() {
      return memoryFills.filter((fill) => fill.userId === ownerUserId && fill.status === "filled");
    },
    async insertFill(doc) {
      const saved = {
        _id: `paper_${Date.now()}_${memoryFills.length + 1}`,
        ...doc,
      };
      memoryFills.push(saved);
      persistFile();
      return saved;
    },
  };
}

/**
 * Ensure Mongo index on `(userId, status, createdAt)` for multi-tenant paper ledgers.
 *
 * @param {import("mongodb").Db} db
 */
export async function ensureAgentPaperTradesIndexes(db) {
  await db
    .collection(AGENT_PAPER_TRADES_COLLECTION)
    .createIndex({ userId: 1, status: 1, createdAt: 1 });
}

/**
 * Unified, tenant-isolated Sandbox Paper Broker Adapter.
 * Supports `"mongo"`, `"file"`, or `"memory"` persistence and scopes every query/fill to `ownerUserId`.
 *
 * @param {{
 *   userId?: string,
 *   requireUserId?: boolean,
 *   store?: "mongo" | "file" | "memory",
 *   ledgerFilePath?: string | null,
 *   getDb?: () => Promise<import("mongodb").Db>,
 *   startingCashUsd?: number,
 *   riskLimits?: object,
 * }} [options]
 */
export function createPaperBrokerAdapter(options = {}) {
  const startingCashUsd = options.startingCashUsd ?? 100_000;
  const getDb = options.getDb || getAgentStateDb;
  const riskLimits = options.riskLimits || {};

  const alsUserId = getAuthPrincipal()?.sub;
  const ownerUserId =
    (typeof options.userId === "string" && options.userId.trim()) ||
    (typeof alsUserId === "string" && alsUserId.trim()) ||
    (options.requireUserId ? "" : LOCAL_OWNER_USER_ID);

  if (!ownerUserId) {
    const err = new Error(
      "userId is required to initialize a tenant-isolated paper broker adapter."
    );
    err.code = "ERR_PAPER_BROKER_USER_REQUIRED";
    err.statusCode = 401;
    throw err;
  }

  const storeType =
    options.store || (options.ledgerFilePath ? "file" : options.getDb ? "mongo" : "mongo");

  const store = createFillsStore({
    storeType,
    getDb,
    ledgerFilePath: options.ledgerFilePath || null,
    ownerUserId,
  });

  const kind = storeType === "mongo" ? "paper" : "paper-local";

  return {
    kind,
    ownerUserId,
    tradingMode: "paper",

    async getAccountSummary() {
      const fills = await store.listFills();
      const state = computePaperAccountState(fills, startingCashUsd);
      return {
        kind,
        userId: ownerUserId,
        currency: "USD",
        cash: state.cash,
        netLiquidationUsd:
          state.cash + state.positions.reduce((sum, p) => sum + Number(p.totalCostUsd || 0), 0),
        startingCashUsd: state.startingCashUsd,
        fillCount: state.fillCount,
        openPositionsCount: state.positions.length,
        liveBroker: false,
      };
    },

    async listOpenOrders() {
      return [];
    },

    async listFills() {
      return store.listFills();
    },

    async getPositions() {
      const fills = await store.listFills();
      const state = computePaperAccountState(fills, startingCashUsd);
      return state.positions;
    },

    async resolveInstrumentConid(buydySymbol, extras = {}) {
      return {
        buydySymbol: String(buydySymbol || "").toUpperCase(),
        isin: extras.isin || null,
        exchange: extras.exchange || null,
        currency: extras.currency || null,
        conid: null,
        status: "simulated_paper",
        note: "Paper adapter simulates execution without IBKR conid.",
      };
    },

    /** The simulator's own rule (whole shares). It places nothing on a real venue. */
    async getContractLot() {
      return { lotSize: 1, minSize: 1, source: "simulated_whole_shares" };
    },

    async previewOrder(order = {}) {
      const fills = await store.listFills();
      const state = computePaperAccountState(fills, startingCashUsd);
      const risk = evaluateOrderRisk(order, riskLimits);
      const reasons = [...risk.reasons];

      const side = String(order.side || "").toUpperCase();
      const qty = Number(order.quantity);
      const symbol = String(order.buydySymbol || order.symbol || "").toUpperCase();

      if (side === "BUY" && risk.notionalUsd !== null && risk.notionalUsd > state.cash) {
        reasons.push("insufficient_paper_cash");
      }
      if (side === "SELL" && Number.isFinite(qty) && qty > 0) {
        const held = state.positions.find((p) => p.buydySymbol === symbol);
        if (!held || held.quantity < qty) {
          reasons.push("insufficient_position_shares_to_sell");
        }
      }

      return {
        simulated: true,
        broker: kind,
        userId: ownerUserId,
        availableCashUsd: state.cash,
        risk: {
          allowed: reasons.length === 0,
          reasons,
          notionalUsd: risk.notionalUsd,
        },
        order,
      };
    },

    async placeOrder(order = {}) {
      const preview = await this.previewOrder(order);
      if (!preview.risk.allowed) {
        const err = new Error(`Paper order rejected: ${preview.risk.reasons.join(",")}`);
        err.statusCode = 400;
        err.risk = preview.risk;
        throw err;
      }

      const doc = {
        userId: ownerUserId,
        buydySymbol: String(order.buydySymbol || order.symbol).toUpperCase(),
        side: String(order.side).toUpperCase(),
        orderType: "LMT",
        quantity: Number(order.quantity),
        limitPrice: Number(order.limitPrice ?? order.price),
        stopLossPrice: order.stopLossPrice ? Number(order.stopLossPrice) : null,
        takeProfitPrice: order.takeProfitPrice ? Number(order.takeProfitPrice) : null,
        status: "filled",
        broker: kind,
        createdAt: new Date(),
        thesis: order.thesis || null,
      };

      return store.insertFill(doc);
    },
  };
}
