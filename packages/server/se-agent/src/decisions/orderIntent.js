import path from "node:path";
import {
  getZonedDateParts,
  lookupStockExchangeSession,
  parseExchangeFromSymbol,
} from "@buydy/iso-opening-hours";
import logger from "@buydy/se-logger";
import { resolveAgentLogDir, writeJsonFileSync } from "./agentLogDir.js";
import { readJsonState } from "../store/localJsonStore.js";
import { openLedgerDb } from "./ledgerDb.js";

export const ORDER_INTENT_TTL_MS = 15 * 60 * 1000;
export const ORDER_INTENT_COLLECTION = "agent_order_intents";
const FILE_NAME = "pending-orders.json";

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function filePath(dir) {
  const folder = resolveAgentLogDir(dir);
  return folder ? path.join(folder, FILE_NAME) : null;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

/**
 * Exchange-local calendar day for the intent key. UTC when the suffix is unknown.
 *
 * @param {string} symbol
 * @param {Date} [now]
 */
export function tradingDayForSymbol(symbol, now = new Date()) {
  const clock = now instanceof Date ? now : new Date(now);
  const suffix = parseExchangeFromSymbol(symbol);
  const zone = lookupStockExchangeSession(suffix)?.timezone || "UTC";
  const parts = getZonedDateParts(zone, clock);
  if (!parts?.year || !parts.month || !parts.day) return clock.toISOString().slice(0, 10);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function intentKey(symbol, tradingDay) {
  return `${upper(symbol)}:${tradingDay}`;
}

function readIntents(dir) {
  const target = filePath(dir);
  if (!target) return { ok: true, intents: [] };
  const state = readJsonState(target, { recoverPrev: true });
  if (state.status === "missing") return { ok: true, intents: [] };
  if (state.status === "unreadable") return { ok: false, intents: [] };
  const intents = Array.isArray(state.value?.intents) ? state.value.intents : [];
  return { ok: true, intents };
}

function writeIntents(dir, intents) {
  const target = filePath(dir);
  if (!target) return;
  writeJsonFileSync(target, { intents });
}

function stillOpen(row, now) {
  const ends = new Date(row?.expiresAt || "").getTime();
  return Number.isFinite(ends) && ends > now.getTime();
}

/**
 * Claim the buy for this symbol and trading day. A live lock blocks a second send
 * for 15 minutes, including the window before the broker snapshot shows the order.
 *
 * @param {string} symbol
 * @param {Date} [now]
 * @param {{ dir?: string, getDb?: Function }} [options]
 */
export async function claimBuyIntent(symbol, now = new Date(), options = {}) {
  const keySymbol = upper(symbol);
  const clock = now instanceof Date ? now : new Date(now);
  if (!keySymbol) return { ok: false, reason: "ORDER_INTENT_LOCKED" };
  const tradingDay = tradingDayForSymbol(keySymbol, clock);
  const key = intentKey(keySymbol, tradingDay);
  const stored = readIntents(options.dir);
  if (!stored.ok) return { ok: false, reason: "LOCAL_STATE_UNREADABLE" };
  const open = stored.intents.filter((row) => stillOpen(row, clock));
  const held = open.find((row) => row.key === key);
  if (held) {
    writeIntents(options.dir, open);
    return { ok: false, reason: "ORDER_INTENT_LOCKED", intent: held };
  }
  const remoteDb = await openLedgerDb(options.getDb);
  if (remoteDb) {
    try {
      const col = remoteDb.collection(ORDER_INTENT_COLLECTION);
      await col.deleteMany({ key, expiresAt: { $lte: clock } });
      const remote = await col.findOne({ key });
      if (remote && new Date(remote.expiresAt).getTime() > clock.getTime()) {
        open.push({
          key,
          symbol: keySymbol,
          tradingDay,
          side: "BUY",
          writtenAt: new Date(remote.writtenAt || clock).toISOString(),
          expiresAt: new Date(remote.expiresAt).toISOString(),
        });
        writeIntents(options.dir, open);
        return { ok: false, reason: "ORDER_INTENT_LOCKED", intent: remote };
      }
    } catch {
      /* the local file is the authority when Mongo is down */
    }
  }
  const intent = {
    key,
    symbol: keySymbol,
    tradingDay,
    side: "BUY",
    writtenAt: clock.toISOString(),
    expiresAt: new Date(clock.getTime() + ORDER_INTENT_TTL_MS).toISOString(),
  };
  writeIntents(options.dir, [...open, intent]);
  try {
    const db = await openLedgerDb(options.getDb);
    if (db) {
      await db.collection(ORDER_INTENT_COLLECTION).insertOne({
        ...intent,
        writtenAt: clock,
        expiresAt: new Date(intent.expiresAt),
      });
    }
  } catch (error) {
    if (error?.code === 11000) return { ok: false, reason: "ORDER_INTENT_LOCKED", intent };
    logger.warn("buy intent saved locally; Mongo copy failed", {
      action: "orderIntentMongoWriteFailed",
      reason: "order_intent_mongo_unreachable",
      symbol: keySymbol,
      error: error?.message || String(error),
    });
  }
  return { ok: true, intent };
}
