import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Canonical trader transitions. Buy edges are read from `openMarketBuy.js`
 * so a new refusal reason shows up here without editing a second list.
 * Payload is the state name plus the event name.
 */

const BUY_SOURCE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../packages/server/se-agent/src/decisions/openMarketBuy.js"
);

const HALT_REASONS = new Set(["placement_disabled", "broker_unavailable", "account_unavailable"]);

/**
 * @param {string} source
 * @returns {string[]}
 */
export function reasonsFromBuySource(source) {
  return [
    ...new Set([...source.matchAll(/reason:\s*["']([a-z0-9_]+)["']/g)].map((match) => match[1])),
  ];
}

/**
 * @param {string[]} reasons
 */
export function buyCheckEdges(reasons) {
  /** @type {Record<string, string>} */
  const edges = { other_refusal: "next_symbol" };
  for (const reason of reasons) {
    if (reason === "placed") edges.placed = "placed";
    else if (HALT_REASONS.has(reason)) edges[reason] = "halted";
    else edges[reason] = "next_symbol";
  }
  return edges;
}

export const TRADER_STATES = Object.freeze({
  cycleStart: "cycle_start",
  gateway: "gateway",
  prep: "prep",
  pause: "pause",
  screen: "screen",
  buyQueue: "buy_queue",
  closeGuard: "close_guard",
  buyCheck: "buy_check",
  nextSymbol: "next_symbol",
  placed: "placed",
  halted: "halted",
});

/** @type {Record<string, Record<string, string>>} */
export const EDGES = {
  cycle_start: {
    session_ready: "gateway",
    session_down: "gateway",
    paper_local: "prep",
  },
  gateway: {
    prep: "prep",
  },
  prep: {
    names: "pause",
    outside_window: "screen",
    empty: "screen",
  },
  pause: {
    preset: "buy_queue",
    empty_preset: "screen",
  },
  screen: {
    ranked: "buy_queue",
  },
  buy_queue: {
    symbol: "close_guard",
    daily_buy_cap: "halted",
    broker_halt: "halted",
  },
  close_guard: {
    proceed: "buy_check",
    skip_read: "next_symbol",
    closed: "next_symbol",
  },
  buy_check: buyCheckEdges(reasonsFromBuySource(fs.readFileSync(BUY_SOURCE, "utf8"))),
  next_symbol: {
    symbol: "close_guard",
    done: "screen",
  },
  placed: {
    more: "buy_queue",
    day_full: "halted",
  },
  halted: {
    resume: "buy_queue",
  },
};

/**
 * @param {string} from
 * @param {string} event
 * @returns {string} next state
 */
export function assertTransition(from, event) {
  const next = EDGES[from]?.[event];
  if (!next) {
    const error = new Error(`illegal trader transition ${from} + ${event}`);
    error.code = "ILLEGAL_TRADER_TRANSITION";
    throw error;
  }
  return next;
}

/**
 * @param {{ placed?: boolean, reason?: string }} buyRes
 * @returns {string}
 */
export function buyEvent(buyRes) {
  if (buyRes?.placed === true) return "placed";
  const reason = String(buyRes?.reason || "");
  if (reason === "daily_buy_cap" || reason === "broker_halt") return reason;
  if (HALT_REASONS.has(reason)) return reason;
  if (EDGES.buy_check[reason]) return reason;
  return "other_refusal";
}

/**
 * @param {Array<{ symbols?: string[] }>} entries
 * @returns {"names"|"outside_window"}
 */
export function prepEvent(entries) {
  const hasNames = (entries || []).some((entry) => (entry?.symbols || []).length > 0);
  return hasNames ? "names" : "outside_window";
}

/**
 * Consult the machine for one buy result. Returns the next state. Throws if illegal.
 *
 * @param {object} buyRes
 */
export function consultBuy(buyRes) {
  const event = buyEvent(buyRes);
  if (buyRes?.closeGuard?.action) {
    const guardTo = assertTransition("close_guard", buyRes.closeGuard.action);
    activeTrace?.note("close_guard", buyRes.closeGuard.action, guardTo);
  }
  const from = event === "daily_buy_cap" || event === "broker_halt" ? "buy_queue" : "buy_check";
  const to = assertTransition(from, event);
  activeTrace?.note(from, event, to);
  return to;
}

/**
 * Diagram text from the live edge table.
 */
export function emitStateMachine() {
  const lines = ["# Trader transitions (derived from code)", ""];
  for (const [from, events] of Object.entries(EDGES)) {
    for (const [event, to] of Object.entries(events)) {
      lines.push(`- ${from} + ${event} -> ${to}`);
    }
  }
  return lines.join("\n");
}

/**
 * @param {number} [limit]
 */
export function createTraderTrace(limit = 20) {
  const recent = [];
  let state = "cycle_start";
  const cap = limit > 0 ? Math.floor(limit) : 20;
  return {
    snapshot() {
      return { state, recent: recent.map((row) => ({ ...row })) };
    },
    apply(event) {
      const from = state;
      const to = assertTransition(from, event);
      recent.push({ from, event, to, at: new Date().toISOString() });
      if (recent.length > cap) recent.shift();
      state = to;
      return this.snapshot();
    },
    note(from, event, to) {
      recent.push({ from, event, to, at: new Date().toISOString() });
      if (recent.length > cap) recent.shift();
      state = to;
    },
  };
}

/** @type {ReturnType<typeof createTraderTrace> | null} */
let activeTrace = null;

/**
 * @param {ReturnType<typeof createTraderTrace> | null} trace
 */
export function bindTraderTrace(trace) {
  activeTrace = trace;
}

export function traderSnapshot() {
  return activeTrace ? activeTrace.snapshot() : { state: "cycle_start", recent: [] };
}
