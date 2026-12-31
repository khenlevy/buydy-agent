import {
  assembleTraderUserMessage,
  buildLiveSessionHeader,
  hasOpenStockExchange,
  symbolExchangeSession,
} from "@buydy/se-agent";
import { mapBrokerBook } from "./traderBook.js";

/**
 * One book for the prompt. The budget line and the memory block both read it.
 * A live order list is compacted. A stored list is kept as it was saved.
 *
 * @param {{ liveLoaded?: boolean, held?: object[], orders?: object[], memoryOrders?: object[] }} input
 */
export function promptBook(input = {}) {
  const positions = Array.isArray(input.held) ? input.held : [];
  const openOrders = input.liveLoaded
    ? mapBrokerBook([], input.orders).orders
    : Array.isArray(input.memoryOrders)
      ? input.memoryOrders
      : [];
  return { positions, openOrders };
}

/**
 * The one screen instruction that is not already in working-memory JSON.
 *
 * @param {{ screenExpired?: boolean }} input
 */
export function continueLine(input = {}) {
  if (input.screenExpired) {
    return "The previous screen expired. Screen an open market again. Do not keep a name from the previous pass.\n\n";
  }
  return "Do not rerun a screen named in trail.\n\n";
}

/**
 * Policy and seat names. Scores stay out of this block.
 *
 * @param {{ policyBlock?: string, seatsBlock?: string }} input
 */
export function assembleMemoryPrefix(input = {}) {
  const parts = [];
  if (input.policyBlock) parts.push(String(input.policyBlock).trimEnd());
  if (input.seatsBlock) parts.push(String(input.seatsBlock).trimEnd());
  if (!parts.length) return "";
  return `${parts.join("\n\n")}\n\n`;
}

/**
 * Book, the already-prepared batch, and markets about to open.
 *
 * @param {{ budgetBlock?: string, preopenBlock?: string, batchBlock?: string }} input
 */
export function assembleBookBlock(input = {}) {
  const parts = [];
  if (input.budgetBlock) parts.push(String(input.budgetBlock).trimEnd());
  if (input.batchBlock) parts.push(String(input.batchBlock).trimEnd());
  if (input.preopenBlock) parts.push(String(input.preopenBlock).trimEnd());
  if (!parts.length) return "";
  return `${parts.join("\n\n")}\n\n`;
}

/**
 * Names already fetched for markets that are about to open. No second screen.
 *
 * @param {Array<{ exchange?: string, symbols?: string[] }>} entries
 */
export function formatPreparedBatch(entries = []) {
  const rows = (Array.isArray(entries) ? entries : [])
    .map((entry) => {
      const exchange = String(entry?.exchange || "").trim();
      const symbols = (entry?.symbols || []).filter(Boolean).slice(0, 8);
      if (!exchange || !symbols.length) return null;
      return { exchange, symbols };
    })
    .filter(Boolean);
  if (!rows.length) return "";
  const first = rows[0].symbols[0];
  const lines = rows.map((row) => `${row.exchange}: ${row.symbols.join(", ")}`);
  return `PREPARED BATCH (already fetched — do not screen again): ${lines.join(" | ")}. REQUIRED_NEXT_STEP: get_company_deep_dive for ${first}.`;
}

const PREPARED_AFTER_OPEN_MS = 60 * 60 * 1000;

/**
 * The prepared batch a cycle may start on: markets about to open or opened in the last hour,
 * without names already held, ordered or seated. The saved batch keeps a market for six hours
 * after its open, so cycles started on PROX.BR (held, Brussels already closed) on 2026-12-31.
 * While any stock market is open, only names trading now stay: the gate refuses the others.
 *
 * @param {Array<{ symbols?: string[], opensAt?: Date|string }>} entries
 * @param {Iterable<string>} taken
 * @param {Date} [now]
 */
export function openPreparedEntries(entries = [], taken = [], now = new Date()) {
  const skip = new Set([...taken].map((symbol) => String(symbol).toUpperCase()));
  const oldest = now.getTime() - PREPARED_AFTER_OPEN_MS;
  const anyOpen = hasOpenStockExchange(now);
  const allowed = (symbol) =>
    symbol &&
    !skip.has(String(symbol).toUpperCase()) &&
    (!anyOpen || symbolExchangeSession(symbol, now).isOpen === true);
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => new Date(entry?.opensAt ?? NaN).getTime() >= oldest)
    .map((entry) => ({
      ...entry,
      symbols: (entry?.symbols || []).filter(allowed),
    }))
    .filter((entry) => entry.symbols.length > 0);
}

/**
 * First symbol in the prepared batch, if one exists.
 *
 * @param {Array<{ symbols?: string[] }>} entries
 */
export function firstPreparedSymbol(entries = []) {
  for (const entry of Array.isArray(entries) ? entries : []) {
    const symbol = (entry?.symbols || []).find(Boolean);
    if (symbol) return String(symbol).trim().toUpperCase();
  }
  return null;
}

/**
 * Fast-changing control tail: screen instruction and working-memory JSON.
 *
 * @param {{ screenExpired?: boolean, compact?: string, lessonsBlock?: string }} input
 */
export function assembleControlTail(input = {}) {
  let text = continueLine(input);
  const compact = input.compact && input.compact !== "{}" ? input.compact : "";
  if (compact) {
    text += `WORKING MEMORY (authoritative compact context — do not invent P&L):\n${compact}\n\n`;
  }
  return text;
}

/**
 * Trader prompt. The gate card is the system prompt, so it is not repeated here.
 * Order: playbook, policy, case, duel, book and clock, control JSON.
 *
 * @param {{ at?: Date, policyBlock?: string, dossierBlock?: string, caseReceipt?: string, comparison?: string, bookBlock?: string, controlTail?: string, haltNote?: string }} input
 */
export function buildCycleContext(input = {}) {
  const at = input.at instanceof Date ? input.at : new Date();
  const header = buildLiveSessionHeader(at);
  const bookAndClock = [input.bookBlock, header, input.haltNote]
    .map((part) => (part == null ? "" : String(part).trim()))
    .filter(Boolean)
    .join("\n\n");
  const { text, prefix } = assembleTraderUserMessage({
    playbook: input.playbook,
    policyBlock: input.policyBlock,
    dossierBlock: input.dossierBlock,
    caseBaseline: input.caseReceipt,
    duelSummary: input.comparison,
    bookAndClock,
    workingMemory: input.controlTail,
  });
  return { header, text, prefix };
}
