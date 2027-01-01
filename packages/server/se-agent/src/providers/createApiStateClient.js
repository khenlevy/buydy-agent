import { gzipSync } from "node:zlib";
import { apiTransportError } from "./createApiDataProvider.js";
import { joinUrl, parseApiResponseText, toQuery } from "./agentApiHttp.js";
import { requestWithRetry } from "./transientRetry.js";

export const STATE_PATH = "/api/v1/agent/v1/state";

/** State documents are small; a slower answer is a failure to report or repeat. */
const STATE_TIMEOUT_MS = 30_000;

/**
 * Case operations that add a row or a count. A repeat after a lost answer would do it twice, so
 * only a rate-limit refusal, which the API sends before doing anything, is repeated.
 */
const ONCE_ONLY_OPS = new Set([
  "bumpPass",
  "recordStoredReject",
  "bulkRecordStoredRejects",
  "appendDecision",
]);

/** The web server in front of the API refuses a body over 1 MB, so a large one goes compressed. */
const COMPRESS_FROM_BYTES = 256 * 1024;

function jsonBody(payload) {
  const text = JSON.stringify(payload ?? {});
  const headers = { "content-type": "application/json" };
  if (Buffer.byteLength(text) < COMPRESS_FROM_BYTES) return { headers, body: text };
  return { headers: { ...headers, "content-encoding": "gzip" }, body: gzipSync(text) };
}

/**
 * A row read over HTTP carries its database id as text and its owner. Neither is the client's to
 * write: sending the id back makes Mongo refuse the update.
 */
function withoutServerFields(value) {
  if (Array.isArray(value)) return value.map(withoutServerFields);
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  const { _id, userId, ...rest } = value;
  return rest;
}

/**
 * HTTP client for journal, memory, and research cases. The API takes the user id from the token.
 * `headers` may be a function, read again for each request: the client lives as long as the trader,
 * and the user can sign in to Buydy after it was made.
 *
 * @param {{ baseUrl: string, headers?: Record<string, string> | (() => Record<string, string>), fetchFn?: typeof fetch }} options
 */
export function createApiStateClient(options) {
  const {
    baseUrl,
    headers = {},
    fetchFn = fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  if (!baseUrl) throw new Error("createApiStateClient requires baseUrl");

  async function requestOnce(path, init) {
    const method = String(init.method || "GET").toUpperCase();
    let resp;
    try {
      resp = await fetchFn(joinUrl(baseUrl, path), {
        ...init,
        signal: AbortSignal.timeout(STATE_TIMEOUT_MS),
        headers: {
          accept: "application/json",
          ...(typeof headers === "function" ? headers() : headers),
          ...(init.headers || {}),
        },
      });
    } catch (error) {
      throw apiTransportError(error, { method, path, timeoutMs: STATE_TIMEOUT_MS, heatmap: false });
    }
    const text = await resp.text();
    const body = parseApiResponseText(text);
    if (!resp.ok) {
      const err = new Error(`API ${resp.status} ${path}: ${text.slice(0, 200)}`);
      err.statusCode = resp.status;
      err.retryAfterSeconds = Number(resp.headers?.get?.("retry-after")) || null;
      throw err;
    }
    return body;
  }

  function request(path, init = {}, { onceOnly = false, route = path.split("?")[0] } = {}) {
    return requestWithRetry(() => requestOnce(path, init), { route, onceOnly, sleep });
  }

  function send(method, path, payload, retry) {
    return request(path, { method, ...jsonBody(payload) }, retry);
  }

  async function callCase(op, args = []) {
    const body = await send(
      "POST",
      `${STATE_PATH}/cases`,
      { op, args: args.map(withoutServerFields) },
      { onceOnly: ONCE_ONLY_OPS.has(op), route: `${STATE_PATH}/cases:${op}` }
    );
    return body?.result;
  }

  return {
    kind: "http",
    async insertJournalEntry(entry) {
      const { userId: _ignored, ...rest } = entry || {};
      const body = await send("POST", `${STATE_PATH}/journal`, rest, { onceOnly: true });
      return body?.entry;
    },
    async listJournalEntries(query = {}) {
      const qs = toQuery({
        kinds: query.kinds,
        symbol: query.symbol,
        since: query.since,
        limit: query.limit,
      });
      const body = await request(`${STATE_PATH}/journal${qs ? `?${qs}` : ""}`);
      return Array.isArray(body?.entries) ? body.entries : [];
    },
    async listActiveTheses(query = {}) {
      const qs = toQuery({ limit: query.limit });
      const body = await request(`${STATE_PATH}/journal/theses${qs ? `?${qs}` : ""}`);
      return new Map(Object.entries(body?.theses || {}));
    },
    async upsertTraderThesis(thesis) {
      const { userId: _ignored, ...rest } = thesis || {};
      const body = await send("POST", `${STATE_PATH}/journal/thesis`, rest);
      return body?.thesis;
    },
    async getTraderMemory() {
      const body = await request(`${STATE_PATH}/memory`);
      return body?.memory;
    },
    async upsertTraderMemory(next) {
      const { userId: _ignored, ...rest } = next || {};
      const body = await send("PUT", `${STATE_PATH}/memory`, rest);
      return body?.memory;
    },
    /** The account's daily value and growth from IBKR, for the customer's results on Buydy. */
    async reportAccountDaily(daily) {
      return send("PUT", `${STATE_PATH}/results`, { daily });
    },
    createResearchStore() {
      return {
        getOpenCase: () => callCase("getOpenCase"),
        latestCase: (symbol) => callCase("latestCase", [symbol]),
        claimSymbol: (symbol, now = new Date(), countThisPass = true) =>
          callCase("claimSymbol", [
            symbol,
            now instanceof Date ? now.toISOString() : now,
            countThisPass,
          ]),
        bumpPass: () => callCase("bumpPass"),
        saveCase: (next) => callCase("saveCase", [next]),
        closeCase: (next) => callCase("closeCase", [next]),
        recordStoredReject: (doc) => callCase("recordStoredReject", [doc]),
        bulkRecordStoredRejects: (closedDocs, decisionDocs) =>
          callCase("bulkRecordStoredRejects", [closedDocs, decisionDocs]),
        cooldownMap: async (now = new Date()) => {
          const rows = await callCase("cooldownMap", [
            now instanceof Date ? now.toISOString() : now,
          ]);
          return new Map(Object.entries(rows || {}));
        },
        closedSymbol: (symbol, now = new Date()) =>
          callCase("closedSymbol", [symbol, now instanceof Date ? now.toISOString() : now]),
        findEvidence: (fp) => callCase("findEvidence", [fp]),
        saveEvidence: (fp, doc) => callCase("saveEvidence", [fp, doc]),
        latestFreshScreen: (now = new Date()) =>
          callCase("latestFreshScreen", [now instanceof Date ? now.toISOString() : now]),
        appendDecision: (doc) => callCase("appendDecision", [doc]),
        listDecisions: () => callCase("listDecisions"),
        getCursor: () => callCase("getCursor"),
        setCursor: (patch) => callCase("setCursor", [patch]),
        getCheckpoint: () => callCase("getCheckpoint"),
        openCheckpoint: (input) => callCase("openCheckpoint", [input]),
        saveCheckpoint: (checkpoint) => callCase("saveCheckpoint", [checkpoint]),
        noteShown: (progress) => callCase("noteShown", [progress]),
        finishCheckpoint: () => callCase("finishCheckpoint"),
      };
    },
  };
}
