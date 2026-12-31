import path from "node:path";
import { upperText } from "../shared/text.js";
import { readJsonFileSync, resolveAgentLogDir, writeJsonFileSync } from "./agentLogDir.js";
import { symbolExchange } from "./venueCooldown.js";

/**
 * Every stock the agent wanted to buy and could not tie to one IBKR contract, one row per symbol.
 * `yarn heal:scan` reports the open rows. A later match closes the row and keeps it as history.
 */
const FILE_NAME = "instrument-misses.json";
const MAX_ROWS = 500;
/** The contract was found; only its order rules could not be read. */
const NOT_A_MISS = new Set(["ibkr_lot_rules_unavailable"]);

function filePath(dir) {
  const folder = resolveAgentLogDir(dir);
  return folder ? path.join(folder, FILE_NAME) : null;
}

function readRows(target) {
  const entries = readJsonFileSync(target)?.entries;
  return entries && typeof entries === "object" ? entries : {};
}

function writeRows(target, entries) {
  const newest = Object.entries(entries)
    .sort(([, a], [, b]) => String(b.lastSeenAt).localeCompare(String(a.lastSeenAt)))
    .slice(0, MAX_ROWS);
  writeJsonFileSync(target, { entries: Object.fromEntries(newest) });
}

/**
 * @param {{
 *   symbol: string,
 *   reason: string,
 *   inputs?: { isin?: string|null, identity?: { name?: string|null, figi?: string|null } }|null,
 *   match?: { conflicts?: string[], candidates?: object[] }|null,
 *   now?: Date,
 *   dir?: string,
 * }} input `match` is what the broker compared: which facts disagreed, and on which contracts
 */
export function recordInstrumentMiss(input = {}) {
  const symbol = upperText(input.symbol);
  const target = filePath(input.dir);
  if (!symbol || !input.reason || NOT_A_MISS.has(input.reason) || !target) return null;
  const at = (input.now instanceof Date ? input.now : new Date()).toISOString();
  const entries = readRows(target);
  const prior = entries[symbol];
  const { isin = null, identity = null } = input.inputs || {};
  const entry = {
    symbol,
    exchange: symbolExchange(symbol),
    reason: input.reason,
    name: identity?.name || null,
    isin,
    figi: identity?.figi || null,
    conflicts: input.match?.conflicts || [],
    candidates: (input.match?.candidates || []).slice(0, 5),
    firstSeenAt: prior?.firstSeenAt || at,
    lastSeenAt: at,
    misses: (Number(prior?.misses) || 0) + 1,
    matchedAt: null,
  };
  writeRows(target, { ...entries, [symbol]: entry });
  return entry;
}

/** The stock has a contract now: close its open row, if any. */
export function closeInstrumentMiss({ symbol, now = new Date(), dir } = {}) {
  const key = upperText(symbol);
  const target = filePath(dir);
  if (!key || !target) return null;
  const entries = readRows(target);
  if (!entries[key] || entries[key].matchedAt) return null;
  const entry = { ...entries[key], matchedAt: now.toISOString() };
  writeRows(target, { ...entries, [key]: entry });
  return entry;
}
