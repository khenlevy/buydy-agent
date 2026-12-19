import path from "node:path";
import { resolveAgentLogDir, readJsonFileSync, writeJsonFileSync } from "./agentLogDir.js";
import { upperText } from "../shared/text.js";

/**
 * A name IBKR lists no contract for (most Brazilian receipts, London's `0xxx` lines) cannot be
 * bought. After one `ibkr_contract_no_match` the walk, the buy plan and the entry gate skip it,
 * so it never takes a seat a tradable name could use. It is tried again when the wait ends.
 */
export const CONTRACT_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
export const CONTRACT_NO_MATCH = "ibkr_contract_no_match";
/** No contract at all, or only the one already pinned to another symbol of the same company. */
const UNLISTED_CAUSES = new Set([CONTRACT_NO_MATCH, "ibkr_contract_pinned_elsewhere"]);
const FILE_NAME = "contract-no-match.json";

function filePath(dir) {
  const folder = resolveAgentLogDir(dir);
  return folder ? path.join(folder, FILE_NAME) : null;
}

/** Entries still waiting, by symbol. */
function activeEntries(dir, now) {
  const target = filePath(dir);
  const entries = target ? readJsonFileSync(target)?.entries : null;
  return Object.fromEntries(
    Object.entries(entries && typeof entries === "object" ? entries : {}).filter(
      ([, entry]) => new Date(entry?.cooldownUntil || "").getTime() > now.getTime()
    )
  );
}

/**
 * Symbols IBKR has no contract for now.
 *
 * @param {Date} [now]
 * @param {{ dir?: string }} [options]
 * @returns {Set<string>}
 */
export function contractCooldownSymbols(now = new Date(), options = {}) {
  return new Set(Object.keys(activeEntries(options.dir, now)));
}

/** The wait that blocks this symbol, or null. */
export function activeContractCooldown(symbol, now = new Date(), options = {}) {
  return activeEntries(options.dir, now)[upperText(symbol)] || null;
}

/**
 * Remember a lot lookup that ended without a contract of the symbol's own. Any other cause, such
 * as a gateway error, records nothing. Expired entries are dropped.
 *
 * @param {{ symbol: string, cause?: string|null, now?: Date, dir?: string }} input
 */
export function recordContractNoMatch(input = {}) {
  const symbol = upperText(input.symbol);
  if (!symbol || !UNLISTED_CAUSES.has(input.cause)) return null;
  const now = input.now instanceof Date ? input.now : new Date();
  const entry = {
    symbol,
    reason: input.cause,
    refusedAt: now.toISOString(),
    cooldownUntil: new Date(now.getTime() + CONTRACT_COOLDOWN_MS).toISOString(),
  };
  const target = filePath(input.dir);
  if (target) {
    writeJsonFileSync(target, { entries: { ...activeEntries(input.dir, now), [symbol]: entry } });
  }
  return entry;
}
