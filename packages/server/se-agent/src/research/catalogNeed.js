import fs from "node:fs";
import path from "node:path";
import { isKnownMetricTopic } from "@buydy/se-agent-gateway";
import { openAbsentByField } from "../decisions/decisionProblems.js";

const FILLER = new Set(["need", "missing", "company", "data"]);

/**
 * Lowercase slug for a catalog topic. Filler words are dropped. Cap 40.
 *
 * @param {string} value
 */
export function normalizeNeedTopic(value) {
  const tokens = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token && !FILLER.has(token));
  return tokens.join("_").slice(0, 40).replace(/_+$/g, "") || "unspecified";
}

/**
 * @param {{ topic?: string, fact?: string }} need
 */
export function formatNeedFocus(need) {
  const fact = String(need?.fact || "").trim();
  const topic = String(need?.topic || "").trim();
  if (!fact || !topic) return "";
  return `NEED [${topic}]: ${fact}`;
}

/**
 * @param {string} focus
 */
export function needTopicFromFocus(focus) {
  const match = String(focus || "").match(/^NEED \[([^\]]+)\]:/);
  return match ? match[1] : null;
}

/**
 * @param {object|null} closedCase
 */
export function catalogNeedFromCase(closedCase) {
  const status = String(closedCase?.status || "").toUpperCase();
  if (status !== "DEFERRED" && status !== "REJECTED") return null;
  const fact = String(closedCase?.need?.fact || "").trim();
  const topic = String(closedCase?.need?.topic || "").trim();
  if (!fact || !topic) return null;
  return {
    topic,
    fact,
    symbol: String(closedCase.symbol || "").toUpperCase(),
    at: closedCase.closedAt || new Date().toISOString(),
  };
}

/**
 * Closed-case sentence. A deferred or rejected need replaces the status line.
 *
 * @param {object|null} closedCase
 * @param {string} [nextSymbol]
 */
export function focusForClosedCase(closedCase, nextSymbol) {
  const pending = catalogNeedFromCase(closedCase);
  if (pending) return { nextFocus: formatNeedFocus(pending), pendingCatalogNeed: pending };
  if (closedCase?.status && closedCase.status !== "OPEN") {
    const symbol = closedCase.symbol;
    const nextFocus = nextSymbol
      ? `${symbol} is ${closedCase.status}. Next name is ${nextSymbol}.`
      : `${symbol} is ${closedCase.status}. ${closedCase.reason || ""}`.trim();
    return { nextFocus, pendingCatalogNeed: null };
  }
  return { nextFocus: "", pendingCatalogNeed: null };
}

/**
 * Topics Autoheal has accepted or verified. Matches topic, field, or key.
 *
 * @param {object|object[]|null} ledger
 */
export function acceptedCatalogTopics(ledger) {
  const topics = new Set();
  const rows = [];
  if (Array.isArray(ledger)) rows.push(...ledger);
  if (Array.isArray(ledger?.cohorts)) rows.push(...ledger.cohorts);
  if (Array.isArray(ledger?.listeners)) rows.push(...ledger.listeners);
  if (Array.isArray(ledger?.rows)) rows.push(...ledger.rows);
  for (const row of rows) {
    const status = String(row?.status || "").toLowerCase();
    if (status !== "accepted" && status !== "verified") continue;
    for (const key of [row?.topic, row?.field, row?.key, row?.id]) {
      const topic = String(key || "").trim();
      if (topic) topics.add(topic);
    }
    if (row?.path === "api.catalog") {
      const id = String(row?.id || "");
      if (id.startsWith("catalog:read:")) topics.add(id.slice("catalog:read:".length));
    }
  }
  return topics;
}

/**
 * Drop a catalog need once Autoheal accepted the topic, the name is held, or it qualified.
 *
 * @param {{ nextFocus?: string, pendingCatalogNeed?: object|null }} memory
 * @param {{ acceptedTopics?: Set<string>|string[], occupied?: Set<string>|string[], qualifiedSymbol?: string }} [context]
 */
export function settleCatalogNeed(memory = {}, context = {}) {
  const pending = memory.pendingCatalogNeed || null;
  const nextFocus = String(memory.nextFocus || "");
  const accepted =
    context.acceptedTopics instanceof Set
      ? context.acceptedTopics
      : new Set(context.acceptedTopics || []);
  const held =
    context.occupied instanceof Set
      ? context.occupied
      : new Set(
          (context.occupied || [])
            .map((symbol) => String(symbol || "").toUpperCase())
            .filter(Boolean)
        );
  const symbol = String(pending?.symbol || "").toUpperCase();
  const qualified = String(context.qualifiedSymbol || "").toUpperCase();
  const focusTopic = needTopicFromFocus(nextFocus);
  const topicHit =
    (focusTopic && accepted.has(focusTopic)) || (pending?.topic && accepted.has(pending.topic));
  const symbolHit = Boolean(symbol && (held.has(symbol) || (qualified && symbol === qualified)));
  if (topicHit || symbolHit) return { nextFocus: "", pendingCatalogNeed: null };
  return { nextFocus, pendingCatalogNeed: pending };
}

const PROBLEMS_FILE = "decision-problems.json";

/**
 * Accepted or verified Autoheal topics. A missing file is an empty set.
 *
 * @param {string} filePath
 */
export function readAcceptedAutohealTopics(filePath) {
  try {
    return acceptedCatalogTopics(JSON.parse(fs.readFileSync(filePath, "utf8")));
  } catch {
    return new Set();
  }
}

function readProblems(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, PROBLEMS_FILE), "utf8"));
    return Array.isArray(parsed?.problems) ? parsed.problems : [];
  } catch {
    return [];
  }
}

function writeProblems(dir, problems, at) {
  const file = path.join(dir, PROBLEMS_FILE);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    file,
    `${JSON.stringify(
      { updatedAt: at, openAbsentByField: openAbsentByField(problems), problems },
      null,
      2
    )}\n`
  );
}

/**
 * One catalog gap per topic. An accepted topic or a known metric id is not a new row.
 *
 * @param {object} input
 */
export function catalogProblemFromNeed(input = {}) {
  const topic = String(input.topic || "").trim();
  if (!topic || !input.problemsDir) return null;
  const accepted =
    input.acceptedTopics instanceof Set
      ? input.acceptedTopics
      : new Set(input.acceptedTopics || []);
  const now = input.now || new Date().toISOString();
  const existing = Array.isArray(input.existingProblems)
    ? input.existingProblems
    : readProblems(input.problemsDir);
  const id = `catalog:read:${topic}`;
  const prior = existing.find((row) => row?.id === id) || null;
  const skip = accepted.has(topic) || isKnownMetricTopic(topic);
  const problems = existing.filter((row) => row?.id !== id);
  if (skip) {
    if (prior && !prior.resolvedAt) {
      problems.push({ ...prior, resolvedAt: now });
      writeProblems(input.problemsDir, problems, now);
    }
    return null;
  }
  const unmapped = input.resolution === "TOOL_UNMAPPED" && input.matchedEndpoint?.path;
  const row = {
    id,
    symbol: String(input.symbol || "").toUpperCase(),
    decision: "read",
    kind: "absent",
    field: unmapped ? String(input.matchedEndpoint.path) : topic,
    path: "api.catalog",
    collection: "agent-gateway",
    job: "trader-catalog-discovery",
    reasonCode: input.resolution === "TOOL_UNMAPPED" ? "TOOL_UNMAPPED" : "CATALOG_MISS",
    problem: String(input.fact || topic),
    at: prior?.at || now,
    lastSeen: now,
    seen: (prior?.seen || 0) + 1,
    resolvedAt: null,
  };
  problems.push(row);
  writeProblems(input.problemsDir, problems, now);
  return row;
}
