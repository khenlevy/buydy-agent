#!/usr/bin/env node
/**
 * Is now a safe moment to restart (or release) the trader? Market-agnostic and read-only.
 *
 * Required (blocking):
 * - no working orders in the profile's book (the book is the agent's last broker read)
 * - no order sent in the last ORDER_INTENT_TTL_MS (an in-flight intent)
 * Preferred (advisory): no exchange of a held or working symbol is in session, and the next
 * moment when no stock exchange in the catalog is in session. Sessions come from the shared
 * exchange catalog (@buydy/iso-opening-hours through se-agent), never from one market's hours.
 *
 *   yarn agent:restart-window [--profile live] [--json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ORDER_INTENT_TTL_MS,
  snapshotExchangeSessions,
  symbolExchangeSession,
} from "@buydy/se-agent";
import { resolveReadStorage } from "@buydy/se-agent-profile";
import { agentHomeDir } from "./deploy/releaseLocalMac/localMacPaths.js";

/** Venues that never close (crypto). They are not a reason to wait. */
const ALWAYS_OPEN = new Set(["BYBIT"]);
const STEP_MS = 5 * 60 * 1000;
const HORIZON_MS = 7 * 24 * 60 * 60 * 1000;

const upper = (v) =>
  String(v || "")
    .trim()
    .toUpperCase();
const symbolOf = (row) => upper(row?.buydySymbol || row?.symbol);

/** Stock exchanges in session at `at` (24/7 venues left out). */
export function openStockExchanges(at) {
  return snapshotExchangeSessions(at)
    .filter((r) => r.isOpen && !ALWAYS_OPEN.has(r.exchange))
    .map((r) => r.exchange);
}

/** First moment from `at` (5-minute steps, 7 days) when no stock exchange is in session. */
export function nextAllClosedAt(at, openAt = openStockExchanges) {
  for (let t = at.getTime(); t <= at.getTime() + HORIZON_MS; t += STEP_MS) {
    if (openAt(new Date(t)).length === 0) return new Date(t);
  }
  return null;
}

/**
 * @param {{ book: object|null, recentOrderEvents: { time: string, symbol?: string }[], at?: Date }} input
 */
export function evaluateRestartWindow({ book, recentOrderEvents = [], at = new Date() }) {
  const blockers = [];
  const orders = Array.isArray(book?.orders) ? book.orders : null;
  if (!book) blockers.push("book_unreadable");
  else if (orders === null) blockers.push("book_orders_unknown");
  else if (orders.length) blockers.push("working_orders");
  const bookTime = Date.parse(book?.updatedAt || "");
  const heldSet = new Set((book?.positions || []).map(symbolOf).filter(Boolean));
  const workingSet = new Set((orders || []).map(symbolOf).filter(Boolean));
  const isSettledInBook = (e) => {
    const sym = upper(e?.symbol);
    const eventTime = Date.parse(e?.time || "");
    if (
      !sym ||
      !Number.isFinite(bookTime) ||
      !Number.isFinite(eventTime) ||
      bookTime <= eventTime
    ) {
      return false;
    }
    if (workingSet.has(sym)) return false;
    if (e?.side === "BUY") return heldSet.has(sym);
    if (e?.side === "SELL") return !heldSet.has(sym);
    return false;
  };
  const inFlight = recentOrderEvents.filter(
    (e) => at.getTime() - Date.parse(e.time) < ORDER_INTENT_TTL_MS && !isSettledInBook(e)
  );
  if (inFlight.length) blockers.push("order_in_flight");

  const held = [...(book?.positions || []), ...(orders || [])].map(symbolOf).filter(Boolean);
  const heldInSession = [...new Set(held)]
    .map((s) => symbolExchangeSession(s, at))
    .filter((s) => s.isOpen && !ALWAYS_OPEN.has(s.exchange))
    .map((s) => `${s.symbol} (${s.exchange})`);
  const openNow = openStockExchanges(at);
  const quietAt = openNow.length ? nextAllClosedAt(at) : at;

  return {
    safe: blockers.length === 0,
    blockers,
    workingOrders: orders?.length ?? null,
    ordersInFlight: inFlight.map((e) => e.symbol || null),
    bookUpdatedAt: book?.updatedAt || null,
    heldInSession,
    openStockExchanges: openNow,
    allMarketsClosedNow: openNow.length === 0,
    nextAllClosedAt: quietAt ? quietAt.toISOString() : null,
    advice: blockers.length
      ? "wait: resolve the blockers first"
      : heldInSession.length
        ? "safe; a held name's market is in session, so a quiet window is better"
        : "safe now",
  };
}

const PLACED = /"kind":"open_market_(buy|sell)".*"placed":true/;

/** Order sends in the profile's day logs within the intent TTL. */
function readRecentOrderEvents(dir, at) {
  const days = [at, new Date(at.getTime() - 24 * 60 * 60 * 1000)].map(
    (d) => `agent-trader-${d.toISOString().slice(0, 10)}.log`
  );
  const out = [];
  for (const name of days) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      if (!PLACED.test(line)) continue;
      try {
        const row = JSON.parse(line);
        if (at.getTime() - Date.parse(row.time) < ORDER_INTENT_TTL_MS) {
          out.push({
            time: row.time,
            symbol: row.meta?.symbol || null,
            side: row.meta?.kind === "open_market_sell" ? "SELL" : "BUY",
          });
        }
      } catch {
        // A torn last line while the agent is writing: not an order event.
      }
    }
  }
  return out;
}

function readBook(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "book.json"), "utf8"));
  } catch {
    return null;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--profile");
  const { dir } = resolveReadStorage(agentHomeDir, i >= 0 ? process.argv[i + 1] : "live");
  const at = new Date();
  const result = evaluateRestartWindow({
    book: readBook(dir),
    recentOrderEvents: readRecentOrderEvents(dir, at),
    at,
  });
  process.stdout.write(
    `${JSON.stringify({ storageDir: path.relative(agentHomeDir, dir), ...result }, null, 2)}\n`
  );
  process.exitCode = result.safe ? 0 : 2;
}
