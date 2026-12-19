import path from "node:path";
import { resolveAgentLogDir, readJsonFileSync, writeJsonFileSync } from "./agentLogDir.js";
import { openLedgerDb } from "./ledgerDb.js";

/** Five trading days, counted as 120 hours from the sale. */
export const POST_SALE_COOLDOWN_MS = 120 * 60 * 60 * 1000;

export const SALE_COOLDOWN_COLLECTION = "agent_sale_cooldowns";
const FILE_NAME = "sale-cooldowns.json";

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function filePath(dir) {
  const folder = resolveAgentLogDir(dir);
  return folder ? path.join(folder, FILE_NAME) : null;
}

/**
 * @param {Date|string|number} soldAt
 * @returns {Date}
 */
export function cooldownUntilFromSale(soldAt) {
  const sold = soldAt instanceof Date ? soldAt : new Date(soldAt);
  return new Date(sold.getTime() + POST_SALE_COOLDOWN_MS);
}

/**
 * @param {string|Date|null|undefined} until
 * @param {Date} [now]
 */
export function saleCooldownActive(until, now = new Date()) {
  const ends = until instanceof Date ? until.getTime() : new Date(until || "").getTime();
  const clock = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return Number.isFinite(ends) && Number.isFinite(clock) && ends > clock;
}

function readBook(dir) {
  const target = filePath(dir);
  if (!target) return {};
  const parsed = readJsonFileSync(target);
  const entries = parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : {};
  return entries;
}

function writeBook(dir, entries) {
  const target = filePath(dir);
  if (!target) return;
  writeJsonFileSync(target, { entries });
}

/**
 * Symbols whose cooldown is still open. The value is the ISO `cooldownUntil`.
 *
 * @param {Date} [now]
 * @param {{ dir?: string }} [options]
 * @returns {Map<string, string>}
 */
export function saleCooldownSymbols(now = new Date(), options = {}) {
  const book = readBook(options.dir);
  const active = new Map();
  for (const [symbol, entry] of Object.entries(book)) {
    if (!saleCooldownActive(entry?.cooldownUntil, now)) continue;
    active.set(upper(symbol), String(entry.cooldownUntil));
  }
  return active;
}

/**
 * @param {string} symbol
 * @param {Date} [now]
 * @param {{ dir?: string }} [options]
 */
export function activeSaleCooldown(symbol, now = new Date(), options = {}) {
  const key = upper(symbol);
  if (!key) return null;
  const entry = readBook(options.dir)[key];
  if (!entry || !saleCooldownActive(entry.cooldownUntil, now)) return null;
  return {
    symbol: key,
    soldAt: entry.soldAt || null,
    cooldownUntil: entry.cooldownUntil,
    exitReason: entry.exitReason || null,
  };
}

/**
 * Remember a closed position so the next buy of the same symbol waits 120 hours.
 * The file write finishes before this function returns. Mongo is the durable copy.
 *
 * @param {{ symbol: string, soldAt?: Date|string, exitReason?: string, dir?: string, getDb?: Function }} input
 */
export async function recordPostSaleCooldown(input = {}) {
  const symbol = upper(input.symbol);
  if (!symbol) return null;
  const soldAt = input.soldAt instanceof Date ? input.soldAt : new Date(input.soldAt || Date.now());
  const cooldownUntil = cooldownUntilFromSale(soldAt);
  const entry = {
    symbol,
    soldAt: soldAt.toISOString(),
    cooldownUntil: cooldownUntil.toISOString(),
    exitReason: input.exitReason || null,
  };
  const book = readBook(input.dir);
  const now = soldAt;
  for (const [key, row] of Object.entries(book)) {
    if (!saleCooldownActive(row?.cooldownUntil, now)) delete book[key];
  }
  book[symbol] = entry;
  writeBook(input.dir, book);
  try {
    const db = await openLedgerDb(input.getDb);
    if (!db) return entry;
    await db.collection(SALE_COOLDOWN_COLLECTION).updateOne(
      { symbol },
      {
        $set: {
          symbol,
          soldAt,
          cooldownUntil,
          exitReason: entry.exitReason,
        },
      },
      { upsert: true }
    );
  } catch {
    /* the file lock is the one the next buy reads */
  }
  return entry;
}
