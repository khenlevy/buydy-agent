import { apiTransportError } from "./createApiDataProvider.js";
import { joinUrl, parseApiResponseText, toQuery } from "./agentApiHttp.js";

export const STATE_PATH = "/api/v1/agent/v1/state";

/**
 * HTTP client for journal, memory, and research cases. The API takes the user id from the token.
 *
 * @param {{ baseUrl: string, headers?: Record<string, string>, fetchFn?: typeof fetch }} options
 */
export function createApiStateClient(options) {
  const { baseUrl, headers = {}, fetchFn = fetch } = options;
  if (!baseUrl) throw new Error("createApiStateClient requires baseUrl");

  async function request(path, init = {}) {
    const method = String(init.method || "GET").toUpperCase();
    let resp;
    try {
      resp = await fetchFn(joinUrl(baseUrl, path), {
        ...init,
        headers: {
          accept: "application/json",
          ...headers,
          ...(init.headers || {}),
        },
      });
    } catch (error) {
      throw apiTransportError(error, { method, path, timeoutMs: null, heatmap: false });
    }
    const text = await resp.text();
    const body = parseApiResponseText(text);
    if (!resp.ok) {
      const err = new Error(`API ${resp.status} ${path}: ${text.slice(0, 200)}`);
      err.statusCode = resp.status;
      throw err;
    }
    return body;
  }

  function send(method, path, payload) {
    return request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    });
  }

  async function callCase(op, args = []) {
    const body = await send("POST", `${STATE_PATH}/cases`, { op, args });
    return body?.result;
  }

  return {
    kind: "http",
    async insertJournalEntry(entry) {
      const { userId: _ignored, ...rest } = entry || {};
      const body = await send("POST", `${STATE_PATH}/journal`, rest);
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
