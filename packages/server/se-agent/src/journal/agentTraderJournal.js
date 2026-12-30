import { getAgentStateDb } from "../store/agentStateDb.js";
import { httpAgentState } from "../store/agentStateBackend.js";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";

export const AGENT_TRADER_JOURNAL_COLLECTION = "agent_trader_journal";

export const JOURNAL_KINDS = Object.freeze([
  "cycle",
  "thesis",
  "recommendation",
  "order",
  "fill",
  "review",
  "outcome",
  "lesson",
  "decision",
  "policy_proposal",
]);

const THESIS_STATUSES = new Set(["open", "closed", "invalidated"]);

let journalIndexesReady = false;

function resolveUserId(userId) {
  const id = typeof userId === "string" && userId.trim() ? userId.trim() : LOCAL_OWNER_USER_ID;
  return id;
}

function clipText(value, max = 800) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * @param {import("mongodb").Db} db
 */
export async function ensureAgentTraderJournalIndexes(db) {
  if (journalIndexesReady) return;
  const col = db.collection(AGENT_TRADER_JOURNAL_COLLECTION);
  await col.createIndex({ userId: 1, createdAt: -1 });
  await col.createIndex({ userId: 1, kind: 1, createdAt: -1 });
  await col.createIndex({ userId: 1, buydySymbol: 1, createdAt: -1 });
  await col.createIndex({ userId: 1, ibkrOrderId: 1 }, { sparse: true });
  journalIndexesReady = true;
}

/**
 * @param {Object} entry
 * @param {{ getDb?: () => Promise<import("mongodb").Db>, userId?: string }} [options]
 */
export async function insertJournalEntry(entry, options = {}) {
  const http = !options.getDb && httpAgentState();
  if (http) return http.insertJournalEntry(entry, options);
  const getDb = options.getDb || getAgentStateDb;
  const db = await getDb();
  await ensureAgentTraderJournalIndexes(db);
  const kind = JOURNAL_KINDS.includes(entry.kind) ? entry.kind : null;
  if (!kind) {
    const err = new Error(`Invalid journal kind: ${entry.kind}`);
    err.code = "ERR_JOURNAL_KIND";
    throw err;
  }
  const doc = {
    userId: resolveUserId(options.userId || entry.userId),
    kind,
    createdAt: entry.createdAt instanceof Date ? entry.createdAt : new Date(),
    buydySymbol: entry.buydySymbol ? String(entry.buydySymbol).trim().toUpperCase() : null,
    ibkrOrderId: entry.ibkrOrderId ? String(entry.ibkrOrderId) : null,
    payload: withAttribution(entry),
  };
  const inserted = await db.collection(AGENT_TRADER_JOURNAL_COLLECTION).insertOne(doc);
  return { ...doc, _id: String(inserted.insertedId) };
}

/**
 * @param {{ userId?: string, kinds?: string[], symbol?: string, since?: Date|string, limit?: number, getDb?: Function }} [query]
 */
export async function listJournalEntries(query = {}) {
  const http = !query.getDb && httpAgentState();
  if (http) return http.listJournalEntries(query);
  const getDb = query.getDb || getAgentStateDb;
  const db = await getDb();
  await ensureAgentTraderJournalIndexes(db);
  const userId = resolveUserId(query.userId);
  const filter = { userId };
  if (Array.isArray(query.kinds) && query.kinds.length > 0) {
    filter.kind = { $in: query.kinds.filter((k) => JOURNAL_KINDS.includes(k)) };
  }
  if (query.symbol) {
    filter.buydySymbol = String(query.symbol).trim().toUpperCase();
  }
  if (query.since) {
    filter.createdAt = { $gte: new Date(query.since) };
  }
  const limit = Math.min(Math.max(Number(query.limit) || 40, 1), 200);
  const rows = await db
    .collection(AGENT_TRADER_JOURNAL_COLLECTION)
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  return rows.map((row) => ({
    ...row,
    _id: String(row._id),
  }));
}

const ARCHETYPE_ALIAS = Object.freeze({
  BUYBACK_ETF_DISLOCATION: "BUYBACK_ETF",
  BUYBACK_ETF: "BUYBACK_ETF",
  CONTAGION_PLUNGE: "CONTAGION_PLUNGE",
  POST_BEAT_PULLBACK: "POST_BEAT_PULLBACK",
  DEEP_VALUE_COMPOUNDER: "DEEP_VALUE_COMPOUNDER",
});

/**
 * Archetype, exchange, sector, and industry for a journal row.
 * `BUYBACK_ETF_DISLOCATION` is stored as `BUYBACK_ETF`. Exchange falls back to the symbol suffix.
 *
 * @param {object} input
 */
export function journalAttribution(input = {}) {
  const symbol = String(input.buydySymbol || input.symbol || "")
    .trim()
    .toUpperCase();
  const suffix = symbol.includes(".") ? symbol.split(".").pop() : null;
  const raw = String(input.archetype || "")
    .trim()
    .toUpperCase();
  return {
    archetype: ARCHETYPE_ALIAS[raw] || raw || null,
    exchange: input.exchange || suffix || null,
    sector: input.sector || null,
    industry: input.industry || null,
  };
}

function withAttribution(entry) {
  const payload = entry.payload && typeof entry.payload === "object" ? { ...entry.payload } : {};
  const attr = journalAttribution({
    ...payload,
    buydySymbol: entry.buydySymbol,
  });
  for (const key of ["archetype", "exchange", "sector", "industry"]) {
    if (payload[key] == null) payload[key] = attr[key];
  }
  return payload;
}

/** `null`, `""`, and `undefined` stay null (Number(null) is 0, which would read as a real price). */
function finiteOrNull(value) {
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function given(thesis, key) {
  return Object.prototype.hasOwnProperty.call(thesis, key) && thesis[key] !== undefined;
}

/** The caller's value when it sent the key, else the stored one. */
function keep(thesis, prior, key, read = (v) => v) {
  return given(thesis, key) ? read(thesis[key]) : (prior[key] ?? null);
}

/**
 * Journal thesis payload. A field the update does not send keeps its stored value,
 * so a stop ratchet cannot wipe the target and a sell cannot wipe the stop, entry,
 * or entry upside that the exit and the day-later checks still need.
 *
 * @param {object} thesis
 * @param {object|null} [existingPayload]
 */
export function thesisPayloadFromInput(thesis = {}, existingPayload = null) {
  const prior = existingPayload || {};
  const status = THESIS_STATUSES.has(thesis.status) ? thesis.status : "open";
  const reasonCodes = given(thesis, "reasonCodes")
    ? (Array.isArray(thesis.reasonCodes) ? thesis.reasonCodes : []).slice(0, 8)
    : Array.isArray(prior.reasonCodes)
      ? prior.reasonCodes
      : [];
  const oneLinerGiven = given(thesis, "oneLiner") || given(thesis, "thesis");
  return {
    side: String(keep(thesis, prior, "side") || "BUY").toUpperCase(),
    viewId: keep(thesis, prior, "viewId"),
    dcfQuality: keep(thesis, prior, "dcfQuality"),
    upsidePct: keep(thesis, prior, "upsidePct", finiteOrNull),
    reasonCodes,
    oneLiner: oneLinerGiven
      ? clipText(thesis.oneLiner || thesis.thesis || "", 280)
      : prior.oneLiner || "",
    plannedStopLoss: keep(thesis, prior, "plannedStopLoss", finiteOrNull),
    plannedTakeProfit: keep(thesis, prior, "plannedTakeProfit", finiteOrNull),
    brokerStopLossPrice: keep(thesis, prior, "brokerStopLossPrice", finiteOrNull),
    brokerTakeProfitPrice: keep(thesis, prior, "brokerTakeProfitPrice", finiteOrNull),
    brokerLimitPrice: keep(thesis, prior, "brokerLimitPrice", finiteOrNull),
    priceCurrency: keep(thesis, prior, "priceCurrency"),
    entryPrice: finiteOrNull(thesis.entryPrice) ?? finiteOrNull(prior.entryPrice),
    entryAt: thesis.entryAt || prior.entryAt || null,
    entryFairValue: keep(thesis, prior, "entryFairValue", finiteOrNull),
    entrySnapshot: given(thesis, "entrySnapshot")
      ? (thesis.entrySnapshot ?? null)
      : (prior.entrySnapshot ?? null),
    highWaterPrice: keep(thesis, prior, "highWaterPrice", finiteOrNull),
    highWaterAt: keep(thesis, prior, "highWaterAt"),
    trailingActive: given(thesis, "trailingActive")
      ? thesis.trailingActive === true
      : prior.trailingActive === true,
    trailingActivatedAt: keep(thesis, prior, "trailingActivatedAt"),
    trailingStop: keep(thesis, prior, "trailingStop", finiteOrNull),
    strategyVerdicts: given(thesis, "strategyVerdicts")
      ? (thesis.strategyVerdicts ?? null)
      : (prior.strategyVerdicts ?? null),
    exitOrderAt: keep(thesis, prior, "exitOrderAt"),
    closedAt: keep(thesis, prior, "closedAt"),
    exitReason: keep(thesis, prior, "exitReason"),
    status,
  };
}

/** An exit the code sent (`exitOrderAt`) that no later book read has closed yet. */
const EXIT_IN_FLIGHT = Object.freeze({
  "payload.status": "invalidated",
  "payload.exitOrderAt": { $ne: null },
  "payload.closedAt": null,
});

/**
 * The row an update lands on. A new BUY only reopens an `open` row. A sell or a close
 * also lands on an exit still in flight (`invalidated`, `exitOrderAt` set, no `closedAt`), so a second
 * exit attempt or the close keeps the stop, entry, and upside of the original buy.
 */
function activeThesisFilter(userId, buydySymbol, thesis) {
  const base = { userId, kind: "thesis", buydySymbol };
  const exitUpdate =
    String(thesis.side || "").toUpperCase() === "SELL" ||
    thesis.status === "closed" ||
    thesis.status === "invalidated";
  if (!exitUpdate) return { ...base, "payload.status": "open" };
  return {
    ...base,
    $or: [{ "payload.status": "open" }, EXIT_IN_FLIGHT],
  };
}

/**
 * Newest thesis row per symbol that still describes a held position: `open`, or an exit
 * in flight (`invalidated`, not yet `closedAt`). Symbols in this map are agent-managed.
 *
 * @param {{ userId?: string, getDb?: Function, limit?: number }} [query]
 * @returns {Promise<Map<string, object>>}
 */
export async function listActiveTheses(query = {}) {
  const http = !query.getDb && httpAgentState();
  if (http) return http.listActiveTheses(query);
  const getDb = query.getDb || getAgentStateDb;
  const db = await getDb();
  await ensureAgentTraderJournalIndexes(db);
  const userId = resolveUserId(query.userId);
  const rows = await db
    .collection(AGENT_TRADER_JOURNAL_COLLECTION)
    .find({
      userId,
      kind: "thesis",
      $or: [{ "payload.status": "open" }, EXIT_IN_FLIGHT],
    })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(Number(query.limit) || 500, 1), 2000))
    .toArray();
  const bySymbol = new Map();
  for (const row of rows) {
    const symbol = String(row.buydySymbol || "").toUpperCase();
    if (!symbol || bySymbol.has(symbol)) continue;
    bySymbol.set(symbol, { ...row, _id: String(row._id) });
  }
  return bySymbol;
}

/**
 * @param {Object} thesis
 * @param {{ getDb?: Function, userId?: string }} [options]
 */
export async function upsertTraderThesis(thesis, options = {}) {
  const http = !options.getDb && httpAgentState();
  if (http) return http.upsertTraderThesis(thesis, options);
  const getDb = options.getDb || getAgentStateDb;
  const db = await getDb();
  await ensureAgentTraderJournalIndexes(db);
  const userId = resolveUserId(options.userId || thesis.userId);
  const buydySymbol = String(thesis.buydySymbol || "")
    .trim()
    .toUpperCase();
  if (!buydySymbol.includes(".")) {
    const err = new Error("buydySymbol must be TICKER.EXCHANGE");
    err.code = "ERR_THESIS_SYMBOL";
    throw err;
  }
  const now = new Date();
  const col = db.collection(AGENT_TRADER_JOURNAL_COLLECTION);
  const existing = await col.findOne(activeThesisFilter(userId, buydySymbol, thesis), {
    sort: { createdAt: -1 },
  });
  const payload = thesisPayloadFromInput(thesis, existing?.payload || null);
  if (existing) {
    await col.updateOne({ _id: existing._id }, { $set: { payload, createdAt: now } });
    return {
      ...existing,
      payload,
      createdAt: now,
      _id: String(existing._id),
      updated: true,
    };
  }
  const inserted = await insertJournalEntry(
    { kind: "thesis", buydySymbol, payload, userId, createdAt: now },
    { getDb: async () => db, userId }
  );
  return { ...inserted, updated: false };
}

/**
 * Deterministic scorecard from recent outcomes (last 20 with numeric P&L).
 *
 * @param {{ userId?: string, getDb?: Function, limit?: number }} [options]
 */
export async function rollupOutcomeScorecard(options = {}) {
  const rows = await listJournalEntries({
    userId: options.userId,
    kinds: ["outcome"],
    limit: options.limit || 20,
    getDb: options.getDb,
  });
  const pnls = rows
    .map((row) => row.payload?.realizedPnlUsd)
    .filter((n) => typeof n === "number" && Number.isFinite(n));
  const winCount = pnls.filter((n) => n > 0).length;
  const lossCount = pnls.filter((n) => n < 0).length;
  const realizedPnlUsd = pnls.reduce((sum, n) => sum + n, 0);
  const expectancyUsd =
    pnls.length > 0 ? Math.round((realizedPnlUsd / pnls.length) * 100) / 100 : null;
  return {
    fills: rows.length,
    winCount,
    lossCount,
    realizedPnlUsd: Math.round(realizedPnlUsd * 100) / 100,
    expectancyUsd,
  };
}

export function clipJournalText(value, max = 800) {
  return clipText(value, max);
}

const JOURNAL_GUARD_KINDS = new Set(["outcome", "order", "review", "decision"]);
const JOURNAL_GUARD_LIMIT = 4;

function guardLabel(row) {
  const payload = row?.payload && typeof row.payload === "object" ? row.payload : {};
  const reasons = []
    .concat(payload.reason, payload.reasons, payload.action, payload.outcome)
    .filter(Boolean)
    .join(" ");
  if (/stop_loss_breached|stop hit/i.test(reasons)) return "stop-out";
  if (/refus|REJECTED|quality_bar|policy_avoid|placement_disabled/i.test(reasons)) return "refusal";
  return null;
}

/**
 * Stop-outs and refusals from the last 30 days for this symbol or industry.
 * An empty match says so. At most four lines.
 *
 * @param {object[]} entries
 * @param {{ symbol?: string, industry?: string }} [scope]
 */
export function journalGuardLines(entries, scope = {}) {
  const symbol = String(scope.symbol || "")
    .trim()
    .toUpperCase();
  const industry = String(scope.industry || "")
    .trim()
    .toLowerCase();
  const lines = [];
  for (const row of Array.isArray(entries) ? entries : []) {
    if (!JOURNAL_GUARD_KINDS.has(row?.kind)) continue;
    const payload = row.payload && typeof row.payload === "object" ? row.payload : {};
    const rowSymbol = String(row.buydySymbol || payload.symbol || payload.buydySymbol || "")
      .trim()
      .toUpperCase();
    const rowIndustry = String(payload.industry || "")
      .trim()
      .toLowerCase();
    const sameSymbol = Boolean(symbol && rowSymbol === symbol);
    const sameIndustry = Boolean(industry && rowIndustry && rowIndustry === industry);
    if (!sameSymbol && !sameIndustry) continue;
    const label = guardLabel(row);
    if (!label) continue;
    const name = rowSymbol || symbol || "name";
    const industryText = payload.industry ? ` ${payload.industry}` : "";
    lines.push(`JOURNAL_30D: ${label} ${name}${industryText}`);
    if (lines.length >= JOURNAL_GUARD_LIMIT) break;
  }
  if (!lines.length) return ["JOURNAL_30D: no stop-out or refusal in 30 days."];
  return lines;
}
