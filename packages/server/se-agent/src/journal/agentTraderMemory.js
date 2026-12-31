import { getAgentStateDb } from "../store/agentStateDb.js";
import { httpAgentState } from "../store/agentStateBackend.js";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { emptyTraderPolicy, normalizeTraderPolicy } from "../policy/updateTraderPolicy.js";
import { clipJournalText } from "./agentTraderJournal.js";
import { keepBestOpportunities } from "./opportunitySlate.js";
import { normalizeReadinessOffer, readinessSymbol } from "../decisions/readinessAfterClose.js";
import { scaleAtNight } from "../llm/nightCapacity.js";
import { settleCatalogNeed } from "../research/catalogNeed.js";
import { DEFAULT_LESSON_TTL_CYCLES, pruneLessons } from "./lessonRecord.js";

export { DEFAULT_LESSON_TTL_CYCLES, normalizeLesson, pruneLessons } from "./lessonRecord.js";

export const AGENT_TRADER_MEMORY_COLLECTION = "agent_trader_memory";

export const HALT_REASONS = Object.freeze([
  "none",
  "daily_loss",
  "drawdown",
  "reserved_cash",
  "ibkr_expired",
  "max_positions",
]);

const SUMMARY_MAX = 880;
const ACTIONS_MAX = 5;
/** Above any real book. At 20 the saved book lost three of 23 holdings on 2026-12-31. */
const POSITIONS_MAX = 200;
let memoryIndexesReady = false;

function resolveUserId(userId) {
  return typeof userId === "string" && userId.trim() ? userId.trim() : LOCAL_OWNER_USER_ID;
}

export function clipCycleSummary(text) {
  return clipJournalText(text, scaleAtNight(SUMMARY_MAX));
}

export function emptyTraderMemory(userId = LOCAL_OWNER_USER_ID) {
  return {
    userId: resolveUserId(userId),
    updatedAt: new Date(0).toISOString(),
    cycleCount: 0,
    playbookId: null,
    ibkr: {
      accountId: null,
      cash: null,
      equity: null,
      buyingPower: null,
      deployedPct: null,
      positionCount: 0,
    },
    peakEquityUsd: null,
    drawdownPct: null,
    halt: { active: false, reason: "none", until: null },
    openPositions: [],
    openOrders: [],
    lastCycleSummary: "",
    lastActions: [],
    scorecard: {
      previews: 0,
      places: 0,
      fills: 0,
      winCount: 0,
      lossCount: 0,
      realizedPnlUsd: 0,
      expectancyUsd: null,
    },
    avoidSymbols: [],
    lessons: [],
    nextFocus: "",
    pendingCatalogNeed: null,
    investigating: null,
    trail: [],
    opportunities: [],
    droppedOpportunity: null,
    lastReadiness: null,
    utcDay: { date: null, startEquityUsd: null },
    policy: emptyTraderPolicy(),
  };
}

/**
 * @param {import("mongodb").Db} db
 */
export async function ensureAgentTraderMemoryIndexes(db) {
  if (memoryIndexesReady) return;
  await db.collection(AGENT_TRADER_MEMORY_COLLECTION).createIndex({ userId: 1 }, { unique: true });
  memoryIndexesReady = true;
}

/**
 * @param {{ userId?: string, getDb?: Function }} [options]
 */
export async function getTraderMemory(options = {}) {
  const http = !options.getDb && httpAgentState();
  if (http) return http.getTraderMemory(options);
  const getDb = options.getDb || getAgentStateDb;
  const db = await getDb();
  await ensureAgentTraderMemoryIndexes(db);
  const userId = resolveUserId(options.userId);
  const doc = await db.collection(AGENT_TRADER_MEMORY_COLLECTION).findOne({ userId });
  if (!doc) return emptyTraderMemory(userId);
  const rest = { ...doc };
  delete rest._id;
  return rest;
}

/**
 * @param {Object} next
 * @param {{ userId?: string, getDb?: Function }} [options]
 */
export async function upsertTraderMemory(next, options = {}) {
  const http = !options.getDb && httpAgentState();
  if (http) return http.upsertTraderMemory(next, options);
  const getDb = options.getDb || getAgentStateDb;
  const db = await getDb();
  await ensureAgentTraderMemoryIndexes(db);
  const userId = resolveUserId(options.userId || next.userId);
  const prev = await getTraderMemory({ userId, getDb: async () => db });
  const merged = mergeTraderMemory(prev, next, userId);
  await db
    .collection(AGENT_TRADER_MEMORY_COLLECTION)
    .updateOne({ userId }, { $set: merged }, { upsert: true });
  return merged;
}

/**
 * @param {Object} prev
 * @param {Object} patch
 * @param {string} userId
 */
export function mergeTraderMemory(prev, patch, userId) {
  const base = { ...emptyTraderMemory(userId), ...prev, ...patch, userId };
  base.lastCycleSummary = clipCycleSummary(base.lastCycleSummary);
  base.nextFocus = clipJournalText(base.nextFocus, scaleAtNight(308));
  base.lastReadiness = normalizeReadinessOffer(base.lastReadiness);
  base.investigating =
    typeof base.investigating === "string" && base.investigating.trim()
      ? base.investigating.trim().slice(0, 40)
      : null;
  base.trail = Array.isArray(base.trail)
    ? base.trail.slice(-scaleAtNight(9)).map((row) => ({
        tool: String(row?.tool || "").slice(0, 64),
        symbol: row?.symbol ? String(row.symbol).slice(0, 40) : null,
        viewId: row?.viewId ? String(row.viewId).slice(0, 64) : null,
        ok: row?.ok !== false,
      }))
    : [];
  base.lastActions = Array.isArray(base.lastActions)
    ? base.lastActions.slice(0, ACTIONS_MAX).map((a) => ({
        type: a.type || "skip",
        symbol: a.symbol || null,
        oneLiner: clipJournalText(a.oneLiner, scaleAtNight(176)),
      }))
    : [];
  base.lessons = pruneLessons(base.lessons, base.cycleCount);
  base.openPositions = Array.isArray(base.openPositions)
    ? base.openPositions.slice(0, POSITIONS_MAX)
    : [];
  base.openOrders = Array.isArray(base.openOrders) ? base.openOrders.slice(0, 20) : [];
  base.avoidSymbols = Array.isArray(base.avoidSymbols)
    ? base.avoidSymbols.slice(0, 40).map((row) => ({
        symbol: String(row.symbol || "").toUpperCase(),
        until: row.until || null,
        reason: clipJournalText(row.reason, scaleAtNight(132)),
      }))
    : [];
  const slateSource = Array.isArray(patch?.opportunities)
    ? patch.opportunities
    : Array.isArray(prev?.opportunities)
      ? prev.opportunities
      : [];
  base.opportunities = keepBestOpportunities([], slateSource).opportunities;
  base.droppedOpportunity =
    patch?.droppedOpportunity !== undefined
      ? patch.droppedOpportunity
      : prev?.droppedOpportunity || null;
  base.policy = normalizeTraderPolicy(patch.policy !== undefined ? patch.policy : prev?.policy);
  const haltReason = HALT_REASONS.includes(base.halt?.reason) ? base.halt.reason : "none";
  base.halt = {
    active: Boolean(base.halt?.active) && haltReason !== "none",
    reason: haltReason,
    until: base.halt?.until || null,
  };
  return base;
}

/**
 * The memory object the prompt and the policy both read.
 * Positions come from the book snapshot. Held and working names leave the
 * opportunity list. A readiness focus for an occupied symbol is cleared.
 *
 * @param {object} [memory]
 * @param {{ positions?: object[], openOrders?: object[] }} [book]
 * @param {Iterable<string>} [occupied]
 * @param {{ liveSlotRoom?: boolean }} [options]
 */
export function memoryForCycle(memory = {}, book = {}, occupied = [], options = {}) {
  const held = new Set(
    Array.from(occupied || [], (symbol) => String(symbol || "").toUpperCase()).filter(Boolean)
  );
  const symbol = readinessSymbol(memory?.nextFocus);
  const openReadiness = symbol && !held.has(symbol.toUpperCase()) ? symbol : null;
  const readinessFocus = symbol && !openReadiness ? "" : String(memory?.nextFocus || "");
  const catalog = settleCatalogNeed(
    { nextFocus: readinessFocus, pendingCatalogNeed: memory?.pendingCatalogNeed || null },
    {
      acceptedTopics: options.acceptedTopics,
      occupied: held,
      qualifiedSymbol: options.qualifiedSymbol,
    }
  );
  const nextFocus = catalog.nextFocus;
  const opportunities = (Array.isArray(memory?.opportunities) ? memory.opportunities : []).filter(
    (row) => !held.has(String(row?.symbol || "").toUpperCase())
  );
  let halt = memory?.halt || null;
  let haltActive = Boolean(halt?.active);
  let haltReason = halt?.reason || null;
  if (haltReason === "max_positions" && options.liveSlotRoom) {
    haltActive = false;
    haltReason = "none";
    halt = { active: false, reason: "none", until: null };
  }
  return {
    readinessSymbol: openReadiness,
    nextFocus,
    opportunities,
    haltActive,
    haltReason,
    memory: {
      ...memory,
      halt,
      openPositions: Array.isArray(book.positions) ? book.positions : [],
      openOrders: Array.isArray(book.openOrders) ? book.openOrders : [],
      nextFocus,
      pendingCatalogNeed: catalog.pendingCatalogNeed,
      opportunities,
    },
  };
}

/**
 * Control-flow projection only. Policy, seats, budget, and case facts live in prose.
 *
 * @param {object} memory
 */
export function formatMemoryForPrompt(memory) {
  if (!memory) return "";
  const cycle = memory.cycleCount ?? 0;
  const lessons = pruneLessons(memory.lessons, cycle).map((row) => ({
    text: row.text,
    ttl_cycles: Math.max(0, row.ttlCycles - (cycle - row.addedCycle)),
  }));
  const actions = (Array.isArray(memory.lastActions) ? memory.lastActions : []).slice(-5);
  const compact = {
    next_question: memory.nextFocus || "",
    cycle_count: cycle,
    last_5_actions: actions.map((row) => ({
      type: row?.type || null,
      symbol: row?.symbol || null,
    })),
    dropped_seat: memory.droppedOpportunity?.symbol || null,
    lessons,
  };
  return JSON.stringify(compact);
}

/**
 * Lessons as a short prose block. Expired lessons are omitted.
 *
 * @param {object} memory
 */
export function formatLessonsForPrompt(memory) {
  if (!memory) return "";
  const lessons = pruneLessons(memory.lessons, memory.cycleCount);
  if (!lessons.length) return "";
  const lines = lessons.map((row) => `- ${row.text}`);
  return `LESSONS (notes only — expire after ${DEFAULT_LESSON_TTL_CYCLES} cycles; do not size or skip from these):\n${lines.join("\n")}`;
}
