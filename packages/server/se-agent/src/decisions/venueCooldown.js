import path from "node:path";
import { resolveAgentLogDir, readJsonFileSync, writeJsonFileSync } from "./agentLogDir.js";

/**
 * After IBKR refuses a name for a trading-permission, market-data or regulatory reason, the
 * whole exchange is not tradable for this account for a day: the walk, the buy plan and the
 * entry gate skip it, and research continues. The broker is the limit, not a configured list.
 */
export const VENUE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const FILE_NAME = "venue-refusals.json";

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

/** Buydy exchange code of a `TICKER.EXCHANGE` symbol (`ALD.AU` → `AU`). */
export function symbolExchange(symbol) {
  const text = upper(symbol);
  const dot = text.lastIndexOf(".");
  return dot > 0 && dot < text.length - 1 ? text.slice(dot + 1) : null;
}

function filePath(dir) {
  const folder = resolveAgentLogDir(dir);
  return folder ? path.join(folder, FILE_NAME) : null;
}

function readBook(dir) {
  const target = filePath(dir);
  if (!target) return {};
  const parsed = readJsonFileSync(target);
  return parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : {};
}

function isActive(until, now) {
  const ends = new Date(until || "").getTime();
  return Number.isFinite(ends) && ends > now.getTime();
}

/**
 * Exchanges cooling down now. The value is the stored entry (`reason`, `cooldownUntil`, ...).
 *
 * @param {Date} [now]
 * @param {{ dir?: string }} [options]
 * @returns {Map<string, object>}
 */
export function venueCooldownExchanges(now = new Date(), options = {}) {
  const active = new Map();
  for (const [exchange, entry] of Object.entries(readBook(options.dir))) {
    if (isActive(entry?.cooldownUntil, now)) active.set(upper(exchange), entry);
  }
  return active;
}

/**
 * The cooldown that blocks this symbol's exchange, or null.
 *
 * @param {string} symbol
 * @param {Date} [now]
 * @param {{ dir?: string }} [options]
 */
export function activeVenueCooldown(symbol, now = new Date(), options = {}) {
  const exchange = symbolExchange(symbol);
  if (!exchange) return null;
  const entry = readBook(options.dir)[exchange];
  return entry && isActive(entry.cooldownUntil, now) ? { exchange, ...entry } : null;
}

/** True when the symbol's exchange is cooling down. */
export function isVenueCooled(symbol, cooled) {
  const exchange = symbolExchange(symbol);
  return Boolean(exchange && cooled.has(exchange));
}

/**
 * Remember one refusal and (re)open the exchange's cooldown. `repeatAfterCooldown` is true when
 * a cooldown for this exchange already ran out and IBKR refused again: the account still
 * cannot trade there, which a person must fix (permission, subscription, or regulation).
 *
 * @param {{ symbol: string, venueReason: string, ibkrMessage?: string, ibkrCode?: string, now?: Date, dir?: string }} input
 */
export function recordVenueRefusal(input = {}) {
  const exchange = symbolExchange(input.symbol);
  if (!exchange || !input.venueReason) return null;
  const now = input.now instanceof Date ? input.now : new Date();
  const book = readBook(input.dir);
  const prior = book[exchange] || null;
  const priorExpired = Boolean(prior?.cooldownUntil) && !isActive(prior.cooldownUntil, now);
  const entry = {
    exchange,
    reason: input.venueReason,
    lastSymbol: upper(input.symbol),
    ibkrCode: input.ibkrCode || null,
    ibkrMessage: input.ibkrMessage || null,
    firstRefusedAt: prior?.firstRefusedAt || now.toISOString(),
    lastRefusedAt: now.toISOString(),
    refusals: (Number(prior?.refusals) || 0) + 1,
    cooldownsServed: (Number(prior?.cooldownsServed) || 0) + (priorExpired ? 1 : 0),
    repeatAfterCooldown: priorExpired || prior?.repeatAfterCooldown === true,
    cooldownUntil: new Date(now.getTime() + VENUE_COOLDOWN_MS).toISOString(),
  };
  book[exchange] = entry;
  const target = filePath(input.dir);
  if (target) writeJsonFileSync(target, { entries: book });
  return entry;
}
