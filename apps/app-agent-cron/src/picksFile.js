import path from "node:path";
import logger from "@buydy/se-logger";
import {
  agentTraderLogDir,
  readJsonRecovered,
  readJsonState,
  writeJsonAtomic,
} from "@buydy/se-agent";
import { bookSource } from "./accountSource.js";
import { rememberNav } from "./navSeries.js";
import { recordSeatChangeShadow } from "./seatChangeShadow.js";

const FILE_NAME = "picks.json";

const picksDir = agentTraderLogDir;

function picksPath(dir) {
  return path.join(dir || picksDir(), FILE_NAME);
}

function symbolOf(row) {
  return String(row?.symbol || "")
    .trim()
    .toUpperCase();
}

/**
 * The board on disk. A new scan reads this before it ranks, so a restart
 * does not clear a name that has not been beaten.
 *
 * @param {string} [dir]
 */
export function readPicks(dir) {
  try {
    const parsed = readJsonRecovered(picksPath(dir));
    if (!parsed) throw new Error("missing");
    const opportunities = Array.isArray(parsed?.opportunities) ? parsed.opportunities : [];
    return {
      updatedAt: parsed?.updatedAt || null,
      opportunities,
      dropped: parsed?.dropped || null,
    };
  } catch {
    return { updatedAt: null, opportunities: [], dropped: null };
  }
}

/**
 * @param {Array<object>} opportunities
 * @param {object|string|null} [dropped]
 * @param {string | { dir?: string, allowEmpty?: boolean }} [dirOrOpts]
 */
export function writePicks(opportunities, dropped = null, dirOrOpts) {
  if (!Array.isArray(opportunities)) return null;
  const dir = typeof dirOrOpts === "string" ? dirOrOpts : dirOrOpts?.dir;
  const allowEmpty = typeof dirOrOpts === "object" && dirOrOpts?.allowEmpty === true;
  const current = readPicks(dir);
  if (!opportunities.length && current.opportunities.length && !allowEmpty) return current;
  const next = {
    updatedAt: new Date().toISOString(),
    opportunities,
    dropped: dropped || null,
  };
  const file = picksPath(dir);
  writeJsonAtomic(file, next, { keepPrev: true });
  // Shadow only, never awaited: a seat change with its snapshot composite beside it.
  void recordSeatChangeShadow({
    before: current.opportunities,
    after: opportunities,
    dir: path.dirname(file),
    at: next.updatedAt,
  });
  return next;
}

const BOOK_FILE = "book.json";

function bookPath(dir) {
  return path.join(dir || picksDir(), BOOK_FILE);
}

/**
 * The latest book written by a finished pass: positions, working orders, and the buy check.
 *
 * @param {string} [dir]
 */
export function readBook(dir) {
  try {
    const parsed = readJsonRecovered(bookPath(dir));
    if (!parsed) throw new Error("missing");
    return {
      updatedAt: parsed?.updatedAt || null,
      positions: Array.isArray(parsed?.positions) ? parsed.positions : [],
      orders: Array.isArray(parsed?.orders) ? parsed.orders : [],
      candidates: Array.isArray(parsed?.candidates) ? parsed.candidates : [],
      sales: Array.isArray(parsed?.sales) ? parsed.sales : [],
      readiness: parsed?.readiness || null,
      source: parsed?.source || null,
      account: parsed?.account || null,
    };
  } catch {
    return {
      updatedAt: null,
      positions: [],
      orders: [],
      candidates: [],
      sales: [],
      readiness: null,
    };
  }
}

/**
 * Account figures for the book being written: the ones passed in, else the ones on disk, and
 * only when they belong to this process's account (a paper NAV never lands on the live book).
 */
function bookAccount(account, dir, source) {
  const mine = (figures) =>
    figures && figures.accountId && figures.accountId === source.accountId ? figures : null;
  return mine(account) || mine(readBook(dir).account);
}

/**
 * @param {{ positions?: object[], orders?: object[], readiness?: object|null }} book
 * @param {string} [dir]
 */
export function writeBook(book, dir) {
  const source = bookSource();
  const next = {
    updatedAt: new Date().toISOString(),
    positions: Array.isArray(book?.positions) ? book.positions : [],
    orders: Array.isArray(book?.orders) ? book.orders : [],
    candidates: Array.isArray(book?.candidates) ? book.candidates : [],
    sales: Array.isArray(book?.sales) ? book.sales : [],
    readiness: book?.readiness || null,
    source,
    account: bookAccount(book?.account, dir, source),
  };
  const file = bookPath(dir);
  if (
    !next.positions.length &&
    readJsonState(file, { recoverPrev: true }).status === "unreadable"
  ) {
    logger.warn("empty book write skipped; the stored book is unreadable", {
      action: "bookWriteSkipped",
      reason: "local_state_unreadable",
      file: BOOK_FILE,
    });
    return readBook(dir);
  }
  writeJsonAtomic(file, next, { keepPrev: true });
  rememberNav(dir || picksDir(), next.account, next.updatedAt);
  return next;
}

/**
 * File rows stay when memory has the same symbol without readings.
 * Memory wins when it has the same symbol with readings.
 *
 * @param {Array<object>} fileRows
 * @param {Array<object>} memoryRows
 */
export function unionPicks(fileRows = [], memoryRows = []) {
  const by = new Map();
  const put = (row) => {
    const symbol = symbolOf(row);
    if (!symbol) return;
    const prev = by.get(symbol);
    if (!prev) {
      by.set(symbol, row);
      return;
    }
    const prevSigns = Object.keys(prev.signs || {}).length;
    const nextSigns = Object.keys(row.signs || {}).length;
    if (nextSigns > 0 || prevSigns === 0) by.set(symbol, row);
  };
  for (const row of fileRows || []) put(row);
  for (const row of memoryRows || []) put(row);
  return [...by.values()];
}
