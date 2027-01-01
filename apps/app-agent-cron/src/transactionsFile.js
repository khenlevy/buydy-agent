import fs from "node:fs";
import path from "node:path";
import {
  advanceTransaction,
  transactionRecord,
  withCloseBenchmarks,
  withConfirmedFills,
  agentTraderLogDir,
  readJsonState,
  writeJsonAtomic,
} from "@buydy/se-agent";
import logger from "@buydy/se-logger";
import { bookSource } from "./accountSource.js";

const FILE_NAME = "transactions.json";
/** Attempts that never became an order. They are many, so they never push a real order out. */
const REFUSED_CAP = 400;
const ORDER_CAP = 5000;

const resolveLogDir = agentTraderLogDir;

/**
 * @param {string} [dir]
 */
function filePath(dir) {
  return path.join(dir || resolveLogDir(), FILE_NAME);
}

/**
 * @param {unknown} value
 */
function asRows(value) {
  return Array.isArray(value) ? value.filter((row) => row && row.id) : [];
}

function capRows(rows) {
  let refused = 0;
  let orders = 0;
  return rows.filter((row) =>
    row.status === "refused" ? (refused += 1) <= REFUSED_CAP : (orders += 1) <= ORDER_CAP
  );
}

/**
 * @param {string} [dir]
 */
export function transactionsFileExists(dir) {
  return fs.existsSync(filePath(dir));
}

/**
 * The only read the page uses.
 *
 * @param {string} [dir]
 * @returns {object[]}
 */
export function readTransactions(dir) {
  const rows = loadTransactionRows(dir);
  return rows || [];
}

/**
 * Null when the file and its previous copy are both unreadable.
 * A missing file is an empty blotter.
 *
 * @param {string} [dir]
 * @returns {object[]|null}
 */
function loadTransactionRows(dir) {
  const state = readJsonState(filePath(dir), { recoverPrev: true });
  if (state.status === "missing") return [];
  if (state.status === "unreadable") return null;
  return asRows(state.value);
}

/**
 * @param {object[]} rows
 * @param {string} [dir]
 */
function writeAll(rows, dir) {
  const folder = dir || resolveLogDir();
  if (loadTransactionRows(dir) == null) {
    logger.warn("blotter write skipped; the stored file is unreadable", {
      action: "transactionsWriteSkipped",
      reason: "local_state_unreadable",
      file: FILE_NAME,
    });
    return [];
  }
  const next = capRows(asRows(rows));
  writeJsonAtomic(path.join(folder, FILE_NAME), next, { keepPrev: true });
  return next;
}

/**
 * Insert or replace by id. Newest first. Refused attempts and real orders have their own caps.
 *
 * @param {object|null|undefined} row
 * @param {string} [dir]
 */
export function upsertTransaction(row, dir) {
  if (!row?.id) return null;
  ensureSeeded(dir);
  const prior = loadTransactionRows(dir);
  if (prior == null) return null;
  const existing = prior.find((item) => item.id === row.id);
  const { brokerMode, accountId } = bookSource();
  // A row keeps the book it was first sent on; a new one is stamped with this process's book.
  const stamped = {
    ...row,
    brokerMode: row.brokerMode || existing?.brokerMode || brokerMode,
    accountId: row.accountId || existing?.accountId || accountId,
  };
  const rows = prior.filter((item) => item.id !== row.id);
  rows.unshift(stamped);
  writeAll(rows, dir);
  return stamped;
}

/**
 * Advance working rows from a trusted book sync snapshot.
 *
 * @param {{
 *   openOrders?: object[],
 *   positions?: object[],
 *   trusted?: boolean,
 *   dir?: string,
 * }} [snap]
 */
export function advanceStoredTransactions(snap = {}) {
  if (snap.trusted !== true) return readTransactions(snap.dir);
  ensureSeeded(snap.dir);
  const rows = readTransactions(snap.dir);
  let changed = false;
  const moved = rows.map((row) => {
    const advanced = advanceTransaction(row, {
      openOrders: snap.openOrders,
      positions: snap.positions,
      trusted: true,
    });
    if (advanced !== row && advanced?.status !== row.status) changed = true;
    return advanced;
  });
  const next = withConfirmedFills(moved, snap);
  if (next !== moved) changed = true;
  if (changed) writeAll(next, snap.dir);
  return next;
}

/**
 * Put each verified close's return against the market on its sale row.
 *
 * @param {Array<object>} closed outcomes after `attachCloseBenchmarks`
 * @param {string} [dir]
 */
export function recordCloseBenchmarks(closed, dir) {
  try {
    const rows = loadTransactionRows(dir);
    if (!rows?.length) return;
    const next = withCloseBenchmarks(rows, closed);
    if (next !== rows) writeAll(next, dir);
  } catch (error) {
    // The journal row still carries the comparison; the close must be journaled either way.
    logger.warn("return against the market not written on the sale row", {
      action: "closeBenchmarkWriteFailed",
      reason: "transactions_write_failed",
      symbols: (closed || []).map((row) => row?.buydySymbol),
      error: error?.message || String(error),
    });
  }
}

/**
 * @param {object} rec
 */
function seedFromAuditRecord(rec) {
  const at = rec.timestamp || rec.time || rec.at || null;
  if (rec.kind === "open_market_buy" || rec.kind === "open_market_sell") {
    return transactionRecord(
      {
        symbol: rec.symbol,
        placed: rec.placed === true,
        reason: rec.reason,
        reasons: rec.reasons,
        action: rec.kind === "open_market_sell" ? "SELL" : "BUY",
        side: rec.kind === "open_market_sell" ? "SELL" : "BUY",
        thesis: rec.thesis || rec.inputs?.order?.thesis || null,
        order: rec.inputs?.order || null,
        quantity: rec.inputs?.quantity,
        limitPrice: rec.inputs?.limitPrice,
        stopLossPrice: rec.inputs?.stopLossPrice,
        at,
      },
      { now: at || undefined }
    );
  }
  if (rec.kind === "tool" && rec.name === "place_limit_order") {
    return transactionRecord(
      {
        name: "place_limit_order",
        ok: rec.ok !== false,
        thesis: rec.arguments?.thesis || rec.thesis || null,
        arguments: rec.arguments || {},
        resultSummary: rec.resultSummary || null,
        error: rec.error || null,
        reason: rec.reason,
        at,
      },
      { now: at || undefined }
    );
  }
  return null;
}

/**
 * @param {string} [dir]
 */
function readAuditSeedRows(dir) {
  const logDir = dir || resolveLogDir();
  if (!fs.existsSync(logDir)) return [];
  const files = fs
    .readdirSync(logDir)
    .filter((name) => /^agent-trader-\d{4}-\d{2}-\d{2}\.log$/.test(name))
    .sort()
    .slice(-7);
  /** @type {Map<string, object>} */
  const byId = new Map();
  for (const name of files) {
    let text = "";
    try {
      text = fs.readFileSync(path.join(logDir, name), "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let raw;
      try {
        raw = JSON.parse(line);
      } catch {
        continue;
      }
      const rec =
        raw && raw.meta && typeof raw.meta === "object"
          ? {
              ...raw.meta,
              time: raw.time,
              timestamp: raw.time,
              kind: raw.meta.kind || "cycle",
              name: raw.meta.tool || raw.meta.name,
            }
          : { ...raw, timestamp: raw.timestamp || raw.time };
      const row = seedFromAuditRecord(rec);
      if (!row?.id) continue;
      // Prefer later lines for the same id.
      byId.set(row.id, row);
    }
  }
  return [...byId.values()].sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}

/**
 * Build the file once from retained daily audit lines when it is absent.
 *
 * @param {string} [dir]
 */
export function ensureSeeded(dir) {
  const target = filePath(dir);
  if (fs.existsSync(target)) return readTransactions(dir);
  const seeded = capRows(readAuditSeedRows(dir));
  writeAll(seeded, dir);
  return seeded;
}

/**
 * Record a buy, sell, or place_limit_order result when it reached the broker.
 *
 * @param {object} result
 * @param {string} [dir]
 */
export function recordBrokerTransaction(result, dir) {
  const row = transactionRecord(result);
  if (!row) return null;
  return upsertTransaction(row, dir);
}
