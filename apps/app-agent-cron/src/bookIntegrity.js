import fs from "node:fs";
import path from "node:path";
import {
  classifyWorkingSellOrders,
  evaluateLiveTradingGate,
  listActiveTheses,
  listJournalEntries,
  resolvePositionScope,
  resolvePositionSymbol,
  resolvePositionValueUsd,
  resolveRiskLimitsFromEnv,
} from "@buydy/se-agent";
import { isLegacyCodeExit } from "./persist/legacyCodeExit.js";

const FILE_NAME = "book-integrity.json";
const MAX_ROWS = 200;
const HOUR_MS = 60 * 60 * 1000;

/** Severity per check. `critical` can lose money now; `warn` drifts; `info` is context. */
export const BOOK_CHECKS = Object.freeze({
  live_gate_refused: "critical",
  orders_unreadable: "critical",
  negative_position: "critical",
  unprotected_position: "critical",
  protection_qty_mismatch: "critical",
  duplicate_exit: "critical",
  thesis_without_position: "warn",
  position_without_thesis: "warn",
  stop_drift: "warn",
  exit_in_flight_stale: "warn",
  duplicate_working_buy: "warn",
  oversize_position: "warn",
  settle_failed: "warn",
  ownership_unknown: "warn",
  code_stop_only: "info",
});

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function signedQty(row) {
  return num(row?.quantity ?? row?.qty ?? row?.position) ?? 0;
}

function row(check, symbol, detail, evidence = {}) {
  return {
    id: `${check}:${symbol || "*"}`,
    check,
    severity: BOOK_CHECKS[check] || "warn",
    symbol: symbol || null,
    detail,
    evidence,
  };
}

function stopPriceOf(ord) {
  return num(ord?.auxPrice) ?? num(ord?.limitPrice) ?? num(ord?.price);
}

function gateRows(gate) {
  if (!gate || !gate.ordersRequested || gate.reasons.length === 0) return [];
  return [
    row(
      "live_gate_refused",
      null,
      `Order placement is on but the env disagrees (${gate.reasons.join(", ")}); every order is refused.`,
      {
        brokerMode: gate.brokerMode,
        realMoney: gate.realMoney,
        reasons: gate.reasons,
      }
    ),
  ];
}

function protectionRows(symbol, qty, thesis, sells) {
  const out = [];
  const payload = thesis.payload || {};
  if (sells.protective.length === 0 && sells.inFlight.length === 0) {
    if (payload.brokerStopLossPrice != null) {
      out.push(
        row(
          "unprotected_position",
          symbol,
          "Agent position whose IBKR stop is no longer working.",
          {
            qty,
            brokerStopLossPrice: payload.brokerStopLossPrice,
          }
        )
      );
    } else if (payload.plannedStopLoss != null) {
      out.push(
        row(
          "code_stop_only",
          symbol,
          "No broker stop; the code checks the stored stop once per pass while the exchange is open.",
          { qty, plannedStopLoss: payload.plannedStopLoss }
        )
      );
    }
    return out;
  }
  for (const ord of sells.protective) {
    const orderQty = Math.abs(signedQty(ord));
    if (orderQty > 0 && Math.abs(orderQty - qty) > 1e-9) {
      out.push(
        row(
          "protection_qty_mismatch",
          symbol,
          `Protective SELL for ${orderQty} shares on a ${qty}-share position.`,
          { qty, orderQty, orderId: ord.ibkrOrderId ?? ord.orderId ?? null }
        )
      );
    }
  }
  const stopOrder = sells.stopOrder;
  const planned = num(payload.plannedStopLoss);
  const currency = upper(payload.priceCurrency || stopOrder?.currency || "USD");
  const brokerStop = stopPriceOf(stopOrder);
  if (stopOrder && currency === "USD" && planned != null && brokerStop != null) {
    if (planned > brokerStop * 1.005) {
      out.push(
        row(
          "stop_drift",
          symbol,
          `Thesis stop ${planned} is above the IBKR stop ${brokerStop}; the ratchet never reached the broker.`,
          { plannedStopLoss: planned, brokerStop }
        )
      );
    }
  }
  return out;
}

/** Exits in flight that together sell more than is held: both filling leaves a short. */
function duplicateExitRows(symbol, qty, sells) {
  const exitQty = sells.inFlight.reduce((sum, ord) => sum + Math.abs(signedQty(ord)), 0);
  if (sells.inFlight.length < 2 && !(exitQty > qty + 1e-9)) return [];
  return [
    row(
      "duplicate_exit",
      symbol,
      `${sells.inFlight.length} working exit SELLs for ${exitQty} shares on a ${qty}-share position.`,
      {
        qty,
        exitQty,
        orderIds: sells.inFlight
          .map((o) => String(o.ibkrOrderId ?? o.orderId ?? ""))
          .filter(Boolean),
      }
    ),
  ];
}

function heldRows(ctx) {
  const out = [];
  const { positions, theses, openOrders, scope, equityUsd, limits, now } = ctx;
  for (const pos of positions) {
    const symbol = resolvePositionSymbol(pos);
    const qty = signedQty(pos);
    if (!symbol || qty === 0) continue;
    if (qty < 0) {
      out.push(
        row("negative_position", symbol, `Short ${qty} shares; the agent only goes long.`, { qty })
      );
      continue;
    }
    const thesis = theses?.get(symbol) || null;
    if (!thesis) {
      if (theses && scope === "agent") {
        out.push(
          row(
            "position_without_thesis",
            symbol,
            "Held with no agent thesis: treated as external and never sold by code.",
            { qty }
          )
        );
      }
      continue;
    }
    const value = resolvePositionValueUsd(pos);
    const weightCap = num(limits.maxPositionWeightPct);
    if (
      equityUsd > 0 &&
      weightCap > 0 &&
      value > 0 &&
      (value / equityUsd) * 100 > weightCap * 1.5
    ) {
      out.push(
        row(
          "oversize_position",
          symbol,
          `Weight ${((value / equityUsd) * 100).toFixed(1)}% vs cap ${weightCap}%.`,
          {
            valueUsd: Math.round(value),
            equityUsd: Math.round(equityUsd),
          }
        )
      );
    }
    if (openOrders == null) continue;
    const sells = classifyWorkingSellOrders(openOrders, symbol);
    out.push(...duplicateExitRows(symbol, qty, sells));
    const payload = thesis.payload || {};
    if (payload.status === "invalidated" && payload.exitOrderAt && sells.inFlight.length === 0) {
      const ageH = (now - new Date(payload.exitOrderAt).getTime()) / HOUR_MS;
      if (ageH > 26) {
        out.push(
          row(
            "exit_in_flight_stale",
            symbol,
            `Exit sent ${Math.round(ageH)}h ago, shares still held, no sell working.`,
            {
              exitOrderAt: payload.exitOrderAt,
              exitReason: payload.exitReason || null,
            }
          )
        );
      }
    }
    out.push(...protectionRows(symbol, qty, thesis, sells));
  }
  return out;
}

function thesisRows(ctx) {
  const { positions, theses, openOrders, now } = ctx;
  if (!theses) return [];
  const held = new Set(positions.filter((p) => signedQty(p) > 0).map(resolvePositionSymbol));
  const workingBuys = new Set(
    (openOrders || []).filter((o) => upper(o?.side) === "BUY").map(resolvePositionSymbol)
  );
  const out = [];
  for (const [symbol, thesis] of theses) {
    if (held.has(symbol) || workingBuys.has(symbol)) continue;
    const at = new Date(thesis.createdAt || 0).getTime();
    if (!(now - at > 24 * HOUR_MS)) continue;
    out.push(
      row(
        "thesis_without_position",
        symbol,
        "Active agent thesis with no shares and no working buy: a close that never settled, or an entry that never filled.",
        {
          status: thesis.payload?.status || null,
          since: thesis.createdAt || null,
        }
      )
    );
  }
  return out;
}

function orderRows(openOrders) {
  if (openOrders == null) {
    return [
      row("orders_unreadable", null, "IBKR open orders could not be read; exits and buys wait."),
    ];
  }
  const counts = new Map();
  for (const ord of openOrders) {
    if (upper(ord?.side) !== "BUY") continue;
    const symbol = resolvePositionSymbol(ord);
    counts.set(symbol, (counts.get(symbol) || 0) + 1);
  }
  return [...counts]
    .filter(([, n]) => n > 1)
    .map(([symbol, n]) =>
      row("duplicate_working_buy", symbol, `${n} working BUY orders.`, {
        count: n,
      })
    );
}

/**
 * Trading invariants on the live book. Pure: every read is passed in.
 *
 * @param {{
 *   positions: object[], openOrders: object[]|null, theses: Map<string, object>|null,
 *   equityUsd?: number|null, limits?: object, gate?: object|null, scope?: string,
 *   settled?: object[], now?: number,
 * }} input
 */
export function computeBookIntegrity(input) {
  const ctx = {
    positions: Array.isArray(input.positions) ? input.positions : [],
    openOrders: input.openOrders,
    theses: input.theses,
    scope: input.scope || "agent",
    equityUsd: num(input.equityUsd) || 0,
    limits: input.limits || {},
    now: input.now ?? Date.now(),
  };
  const rows = [
    ...gateRows(input.gate),
    ...orderRows(ctx.openOrders),
    ...heldRows(ctx),
    ...thesisRows(ctx),
  ];
  if (input.theses == null) {
    rows.push(
      row("ownership_unknown", null, "Agent theses could not be read; no sell runs until they can.")
    );
  }
  for (const settled of input.settled || []) {
    if (settled.result === "settle_failed") {
      rows.push(row("settle_failed", settled.symbol, `Close could not settle: ${settled.error}`));
    }
  }
  return rows;
}

function integrityPath(dir) {
  return path.join(dir, FILE_NAME);
}

/**
 * Merge this pass's rows into the file: `at` first seen, `lastSeen`, `seen`, and
 * `resolvedAt` when a later pass no longer emits the id. Open rows first, cap 200.
 *
 * @param {object[]} rows
 * @param {{ dir: string, at?: string }} opts
 */
export function writeBookIntegrity(rows, opts) {
  const at = opts.at || new Date().toISOString();
  const file = integrityPath(opts.dir);
  let existing = [];
  try {
    existing = JSON.parse(fs.readFileSync(file, "utf8")).rows || [];
  } catch {
    existing = [];
  }
  const incoming = new Map(rows.map((r) => [r.id, r]));
  const merged = [];
  const seenIds = new Set();
  for (const prior of existing) {
    const next = incoming.get(prior.id);
    seenIds.add(prior.id);
    if (next) {
      merged.push({
        ...prior,
        ...next,
        at: prior.resolvedAt ? at : prior.at,
        lastSeen: at,
        seen: (prior.seen || 1) + 1,
        resolvedAt: null,
      });
    } else {
      merged.push({ ...prior, resolvedAt: prior.resolvedAt || at });
    }
  }
  for (const next of rows) {
    if (seenIds.has(next.id)) continue;
    merged.push({ ...next, at, lastSeen: at, seen: 1, resolvedAt: null });
  }
  const rank = { critical: 0, warn: 1, info: 2 };
  merged.sort((a, b) => {
    const open = Number(Boolean(a.resolvedAt)) - Number(Boolean(b.resolvedAt));
    if (open) return open;
    const sev = (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
    if (sev) return sev;
    return String(b.lastSeen).localeCompare(String(a.lastSeen));
  });
  const kept = merged.slice(0, MAX_ROWS);
  const open = kept.filter((r) => !r.resolvedAt);
  const summary = {
    critical: open.filter((r) => r.severity === "critical").length,
    warn: open.filter((r) => r.severity === "warn").length,
    info: open.filter((r) => r.severity === "info").length,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ updatedAt: at, summary, rows: kept }, null, 2)}\n`);
  fs.renameSync(tmp, file);
  return { summary, rows: kept };
}

async function readOrders(broker) {
  if (typeof broker?.listOpenOrders !== "function") return [];
  try {
    const rows = await broker.listOpenOrders();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return null;
  }
}

/**
 * Add held symbols whose newest thesis is a legacy code exit to the active-thesis map, so the
 * book check counts them as the agent's own (same rule as `managedSymbols`).
 */
export async function withLegacyHeldTheses(theses, positions, newestThesis) {
  if (!theses) return theses;
  const out = new Map(theses);
  for (const pos of positions || []) {
    const symbol = upper(resolvePositionSymbol(pos));
    if (!symbol || out.has(symbol) || !(signedQty(pos) > 0)) continue;
    const row = await newestThesis(symbol).catch(() => null);
    if (isLegacyCodeExit(row)) out.set(symbol, row);
  }
  return out;
}

/**
 * Read the live book, compute the invariants, and write `book-integrity.json`.
 * Skipped (returns null) when the broker book cannot be read this pass. Never throws.
 *
 * @param {{ broker: object, env: object, equityUsd?: number|null, settled?: object[], dir: string, userId: string, getDb?: Function, listTheses?: Function }} input
 */
export async function recordBookIntegrity(input) {
  try {
    if (typeof input.broker?.getPositions !== "function") return null;
    const positions = await input.broker.getPositions();
    if (!Array.isArray(positions)) return null;
    const openOrders = await readOrders(input.broker);
    const listTheses = input.listTheses || listActiveTheses;
    const activeTheses = await listTheses({
      userId: input.userId,
      getDb: input.getDb,
    }).catch(() => null);
    const newestThesis =
      input.newestThesis ||
      (async (symbol) =>
        (
          await listJournalEntries({
            userId: input.userId,
            getDb: input.getDb,
            kinds: ["thesis"],
            symbol,
            limit: 1,
          })
        )[0] || null);
    const theses = await withLegacyHeldTheses(activeTheses, positions, newestThesis);
    const rows = computeBookIntegrity({
      positions,
      openOrders,
      theses,
      equityUsd: input.equityUsd,
      limits: resolveRiskLimitsFromEnv(input.env),
      gate: evaluateLiveTradingGate(input.env),
      scope: resolvePositionScope(input.env, input.broker.kind),
      settled: input.settled,
    });
    return writeBookIntegrity(rows, { dir: input.dir });
  } catch {
    return null;
  }
}
