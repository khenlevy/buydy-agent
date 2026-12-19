import fs from "node:fs";
import path from "node:path";
import { clock } from "./traceFormat.js";

/**
 * Which book a trace row belongs to. One Mac runs three books over time: IBKR paper on the dev
 * profile (a DU account), the local simulated ledger (prod profile, paper-local) and the real
 * account (prod profile, ibkr-live). The daily log, transactions.json and book.json mix them,
 * so the page shows the current account only and keeps the rest as labeled history.
 *
 * A row stamped with `brokerMode` (and `accountId`) is placed by its stamp. An older row is
 * placed by time: it belongs to the mode whose cycle_start window holds it.
 */

const MODES = {
  "ibkr-live": { label: "LIVE · REAL MONEY", short: "live", tone: "live" },
  "ibkr-paper": { label: "IBKR PAPER", short: "IBKR paper", tone: "paper" },
  "paper-local": { label: "SIMULATED", short: "simulated", tone: "sim" },
};

/** Label, short word and tone of a broker mode. */
export function modeOf(brokerKind) {
  const key = String(brokerKind || "").toLowerCase();
  return MODES[key] || { label: "UNKNOWN MODE", short: key || "unknown", tone: "paper" };
}

function sameSource(a, b) {
  if (a.brokerKind !== b.brokerKind) return false;
  return !a.accountId || !b.accountId || a.accountId === b.accountId;
}

/**
 * Contiguous runs of one broker mode (and account), oldest first, from the cycle_start rows.
 *
 * @param {object[]} records oldest first
 * @returns {Array<{ brokerKind: string, accountId: string|null, from: string, to: string|null, start: object }>}
 */
export function modeWindows(records = []) {
  const windows = [];
  for (const rec of records) {
    if (rec?.kind !== "cycle_start" || !rec.brokerKind) continue;
    const source = { brokerKind: rec.brokerKind, accountId: rec.accountId || null };
    const last = windows[windows.length - 1];
    if (last && sameSource(last, source)) {
      last.start = rec;
      last.accountId = last.accountId || source.accountId;
      continue;
    }
    if (last) last.to = rec.timestamp;
    windows.push({ ...source, from: rec.timestamp, to: null, start: rec });
  }
  return windows;
}

/** The window the agent runs in now (the newest), or null. */
export function currentWindow(records = []) {
  const windows = modeWindows(records);
  return windows[windows.length - 1] || null;
}

function timeOf(row) {
  const t = Date.parse(row?.at || row?.timestamp || row?.time || row?.updatedAt || "");
  return Number.isFinite(t) ? t : null;
}

/** True when a row belongs to `window`: by its stamp, else by its time. */
export function inWindow(row, window) {
  if (!window) return true;
  if (row?.brokerMode) {
    if (row.brokerMode !== window.brokerKind) return false;
    return !row.accountId || !window.accountId || row.accountId === window.accountId;
  }
  const t = timeOf(row);
  const from = Date.parse(window.from);
  return t !== null && Number.isFinite(from) && t >= from;
}

/** The mode a history row ran under: its stamp, else the window that holds its time. */
export function rowMode(row, windows = []) {
  if (row?.brokerMode) return row.brokerMode;
  const t = timeOf(row);
  if (t === null) return null;
  for (let i = windows.length - 1; i >= 0; i -= 1) {
    if (t >= Date.parse(windows[i].from)) return windows[i].brokerKind;
  }
  return null;
}

/** Split cards (newest first) into the current window's passes and earlier modes. */
export function splitCards(cards = [], window = null) {
  if (!window) return { current: cards, other: [] };
  const current = [];
  const other = [];
  for (const card of cards) {
    const mine = card.brokerKind
      ? card.brokerKind === window.brokerKind
      : inWindow({ timestamp: card.startedAt || card.timestamp }, window);
    const after = inWindow({ timestamp: card.startedAt || card.timestamp }, window);
    (mine && after ? current : other).push(card);
  }
  return { current, other };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** book-integrity.json counts, or null. */
export function readBookIntegrity(logDir) {
  const file = readJson(path.join(logDir, "book-integrity.json"));
  const rows = Array.isArray(file?.rows) ? file.rows : Array.isArray(file) ? file : null;
  if (!rows) return null;
  return {
    at: file?.updatedAt || file?.at || null,
    critical: rows.filter((row) => row?.severity === "critical" && !row.resolvedAt).length,
    warn: rows.filter((row) => row?.severity === "warn" && !row.resolvedAt).length,
  };
}

const REFUSAL_KINDS = new Set(["open_market_buy", "open_market_sell"]);
const QUIET_REASONS = new Set(["no_open_market", "hold", "none"]);

/** Reasons buys and sells did not go out in this window, most frequent first. */
export function refusalTally(records = [], window = null) {
  const tally = new Map();
  for (const rec of records) {
    if (!REFUSAL_KINDS.has(rec?.kind) || rec.placed === true) continue;
    if (!inWindow(rec, window)) continue;
    const reason = String(rec.reason || "").trim();
    if (!reason || QUIET_REASONS.has(reason) || rec.action === "HOLD") continue;
    const key = rec.venueReason ? `${reason}:${rec.venueReason}` : reason;
    tally.set(key, (tally.get(key) || 0) + 1);
  }
  return [...tally.entries()].sort((a, b) => b[1] - a[1]);
}

/**
 * Where book.json came from: this window, another mode, or unknown and older than this window.
 *
 * @returns {{ ok: boolean, words: string }}
 */
export function bookStanding(book, window) {
  if (!book?.updatedAt || !window) return { ok: true, words: "" };
  const source = book.source?.brokerMode
    ? { brokerMode: book.source.brokerMode, accountId: book.source.accountId, at: book.updatedAt }
    : { at: book.updatedAt };
  if (inWindow(source, window)) return { ok: true, words: "" };
  const from = source.brokerMode ? modeOf(source.brokerMode).short : "an earlier mode";
  return {
    ok: false,
    words: `The book on disk is from ${from} (${clock(book.updatedAt)}), not this account. It is replaced at the next live book read.`,
  };
}
