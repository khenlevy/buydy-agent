import fs from "node:fs";
import path from "node:path";
import { argsSymbol } from "./traceFormat.js";

const DAY_FILE = /^agent-trader-\d{4}-\d{2}-\d{2}\.log$/;

/** Daily-file line `{ time, level, message, meta }` → flat trace record. Legacy rows pass through. */
function normalizeRecord(raw) {
  if (raw && raw.meta && typeof raw.meta === "object") {
    return {
      ...raw.meta,
      time: raw.time,
      timestamp: raw.time,
      message: raw.message,
      level: raw.level,
      kind: raw.meta.kind || "cycle",
      name: raw.meta.tool || raw.meta.name,
    };
  }
  return { ...raw, time: raw.timestamp || raw.time };
}

/** @param {string} text */
function parseLines(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      rows.push(normalizeRecord(JSON.parse(line)));
    } catch {
      /* skip a torn line */
    }
  }
  return rows;
}

/**
 * The last `limit` records of the two newest daily files, oldest first.
 *
 * @param {string} logDir
 * @param {number} [limit]
 */
export function readRecentRecords(logDir, limit = 500) {
  if (!fs.existsSync(logDir)) return [];
  const files = fs
    .readdirSync(logDir)
    .filter((name) => DAY_FILE.test(name))
    .sort()
    .slice(-2);
  const rows = files.flatMap((name) =>
    parseLines(fs.readFileSync(path.join(logDir, name), "utf8"))
  );
  rows.sort((a, b) => String(a.timestamp || "").localeCompare(String(b.timestamp || "")));
  return rows.slice(-limit);
}

function newCard(rec) {
  return {
    cycleId: rec.cycleId || null,
    timestamp: rec.timestamp,
    playbookId: rec.playbookId || null,
    brokerKind: rec.brokerKind || null,
    events: [],
    status: "open",
    answer: "",
    error: "",
  };
}

const CASE_FIELDS = ["caseSymbol", "caseStatus", "caseReason", "nextSymbol"];

function applyCycleDone(card, rec) {
  card.status = rec.stopReason || "done";
  card.answer = rec.answer || "";
  card.endedAt = rec.timestamp || card.endedAt;
  card.iterations = rec.iterations;
  card.toolCount = rec.toolCount;
  card.read = rec.read;
  card.write = rec.write;
  card.stepCap = rec.stepCap;
  card.toolCap = rec.toolCap;
  card.textCap = rec.textCap;
  for (const field of CASE_FIELDS) {
    if (rec[field]) card[field] = rec[field];
  }
}

function applyCycleFailed(card, rec) {
  card.status = "failed";
  card.error = rec.error || "";
  if (rec.failure) card.failure = rec.failure;
  card.endedAt = rec.timestamp || card.endedAt;
}

function applyPolicy(card, rec) {
  if (rec.nextViewId) card.nextViewId = rec.nextViewId;
  if (Array.isArray(rec.opportunities)) {
    card.opportunities = rec.opportunities;
    card.droppedOpportunity = rec.droppedOpportunity || null;
  }
  if (rec.book) card.book = rec.book;
  if (rec.investigating) card.investigating = String(rec.investigating);
  if (rec.nextFocus) card.nextFocus = String(rec.nextFocus);
  if (rec.caseStatus) {
    card.caseSymbol = rec.caseSymbol || card.caseSymbol;
    card.caseStatus = rec.caseStatus;
    card.caseReason = rec.caseReason || card.caseReason;
    card.nextSymbol = rec.nextSymbol || card.nextSymbol;
  }
}

function applyCycleStart(card, rec) {
  card.startedAt = rec.timestamp;
}

/** Per-kind card updates. Kinds not listed only add the event. */
const APPLY_BY_KIND = {
  cycle: applyCycleDone,
  cycle_failed: applyCycleFailed,
  policy: applyPolicy,
  cycle_start: applyCycleStart,
};

function applyRecord(card, rec, kind) {
  card.events.push(rec);
  if (rec.playbookId) card.playbookId = rec.playbookId;
  if (rec.brokerKind) card.brokerKind = rec.brokerKind;
  if (rec.prompt) card.prompt = rec.prompt;
  APPLY_BY_KIND[kind]?.(card, rec);
}

/**
 * Group audit rows into cycle cards. Older rows without cycleId stay standalone.
 *
 * @param {Array<object>} records
 */
export function groupAgentTrace(records = []) {
  /** @type {Map<string, object>} */
  const byId = new Map();
  for (const rec of records) {
    const kind = rec.kind || "cycle";
    const id = rec.cycleId || `${kind}:${rec.timestamp}`;
    if (!byId.has(id)) byId.set(id, newCard(rec));
    applyRecord(byId.get(id), rec, kind);
  }
  const cards = [...byId.values()];
  cards.forEach((card, index) => {
    if (card.status === "open" && index < cards.length - 1) card.status = "stopped";
  });
  return cards;
}

/** The symbol the newest tool call of this card named, or "". */
export function investigatingSymbol(card) {
  if (!card) return "";
  const events = card.events || [];
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const rec = events[i];
    if (rec.kind !== "tool") continue;
    const symbol = argsSymbol(rec.arguments || {});
    if (symbol) return String(symbol);
  }
  return "";
}

/** @param {Array<object>} cards */
export function findLiveCard(cards) {
  return cards.find((card) => card.status === "open") || null;
}
