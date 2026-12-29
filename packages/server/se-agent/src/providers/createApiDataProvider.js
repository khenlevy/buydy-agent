import logger from "@buydy/se-logger";
import { unreachableDisclosureRead } from "../disclosures/disclosureAccess.js";
import { noteTraffic } from "./buydyTraffic.js";
import { readWithRetry } from "./transientRetry.js";

function joinUrl(baseUrl, path) {
  return `${String(baseUrl).replace(/\/+$/, "")}${path}`;
}

function toQuery(params) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === "") continue;
    if (Array.isArray(value)) qs.set(key, value.join(","));
    else if (typeof value === "boolean") qs.set(key, value ? "true" : "false");
    else qs.set(key, String(value));
  }
  return qs.toString();
}

/**
 * Heatmap requests run one at a time with a short rest between them, and give up before the
 * agent waits on a killed container. Back-to-back ~42 s requests OOM-killed prod stocks-api
 * 16 times on 2026-12-09; after its clamp and index a page takes ~4-6 s, so 5 s apart keeps
 * the API at most one heatmap page busy at a time.
 */
/** Agent market reads on the stocks API (`apps/app-stocks-api/src/agent/marketRouter.js`). */
export const MARKET_PATH = "/api/v1/agent/v1/market";

export const HEATMAP_MIN_GAP_MS = 5_000;
export const HEATMAP_TIMEOUT_MS = 75_000;
/** Filings and the shock watchlist are small reads; a slower one is a failure to retry. */
export const MARKET_READ_TIMEOUT_MS = 20_000;

/** Named transport failure: `screen_timeout` / `api_timeout` when we gave up, else `api_unavailable`. */
export function apiTransportError(error, { method, path, timeoutMs, heatmap }) {
  const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
  const reason = timedOut ? (heatmap ? "screen_timeout" : "api_timeout") : "api_unavailable";
  const cause = error?.cause?.code || error?.code || error?.cause?.message || error?.message;
  const route = String(path).split("?")[0];
  const detail = timedOut ? `no answer in ${Math.round(timeoutMs / 1000)}s` : String(cause || "");
  const err = new Error(`${reason}: ${method} ${route} (${detail})`);
  err.reason = reason;
  err.cause = error;
  return err;
}

/** The readable part of an API error body: Buydy errors are `{ error: true, message, code }`. */
function apiErrorText(body) {
  const message = typeof body?.message === "string" ? body.message : "";
  const error = typeof body?.error === "string" ? body.error : "";
  const code = typeof body?.code === "string" ? ` (${body.code})` : "";
  return `${message || error}${code}`.trim();
}

/**
 * HTTP transport against the stocks API. Filings have no Mongo fallback.
 *
 * @param {{ baseUrl: string, headers?: Record<string, string>, fetchFn?: typeof fetch }} options
 */
export function createApiDataProvider(options) {
  const {
    baseUrl,
    headers = {},
    fetchFn = fetch,
    heatmapGapMs = HEATMAP_MIN_GAP_MS,
    heatmapTimeoutMs = HEATMAP_TIMEOUT_MS,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  if (!baseUrl) {
    throw new Error("createApiDataProvider requires baseUrl");
  }

  async function request(path, init = {}, { timeoutMs = null, heatmap = false } = {}) {
    const method = String(init.method || "GET").toUpperCase();
    const started = Date.now();
    let resp;
    try {
      resp = await fetchFn(joinUrl(baseUrl, path), {
        ...init,
        ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
        headers: {
          accept: "application/json",
          ...headers,
          ...(init.headers || {}),
        },
      });
    } catch (error) {
      noteTraffic({
        kind: "api",
        method,
        path,
        status: null,
        ms: Date.now() - started,
      });
      throw apiTransportError(error, { method, path, timeoutMs, heatmap });
    }
    noteTraffic({
      kind: "api",
      method,
      path,
      status: resp.status,
      ms: Date.now() - started,
    });
    const text = await resp.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text.slice(0, 400) };
    }
    if (!resp.ok) {
      const err = new Error(
        `API ${resp.status} ${path}: ${apiErrorText(body) || text.slice(0, 200)}`
      );
      err.statusCode = resp.status;
      throw err;
    }
    return body;
  }

  function postJson(path, payload, options) {
    return request(
      path,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
      options
    );
  }

  let heatmapQueue = Promise.resolve();
  let heatmapDoneAt = 0;
  /** One heatmap request at a time, {@link HEATMAP_MIN_GAP_MS} after the previous one ended. */
  function heatmapRequest(path) {
    const run = heatmapQueue.then(async () => {
      const wait = heatmapDoneAt + heatmapGapMs - Date.now();
      if (heatmapDoneAt > 0 && wait > 0) await sleep(wait);
      try {
        return await request(path, {}, { timeoutMs: heatmapTimeoutMs, heatmap: true });
      } finally {
        heatmapDoneAt = Date.now();
      }
    });
    heatmapQueue = run.catch(() => {});
    return run;
  }

  return {
    kind: "api",
    baseUrl,

    async createSavedView({ kind, name, body = {} }) {
      const path =
        kind === "etf"
          ? "/api/v1/etf/views"
          : kind === "indexes"
            ? "/api/v1/indexes/views"
            : "/api/v1/metrics/heatmap/views";
      return request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, name, kind }),
      });
    },

    async getIndexDailyPoints({ marketCode, indexSymbol }) {
      const code = encodeURIComponent(String(marketCode || ""));
      const body = await request(`/api/v1/indexes/markets/${code}`);
      if (!indexSymbol || !body) return body;
      return body;
    },

    async screenStocksHeatmap(params) {
      const qs = toQuery({
        groupBy: params.groupBy,
        groupName: params.groupName,
        metrics: params.metrics,
        completeMetrics: params.completeMetrics,
        onlyComplete: params.onlyComplete,
        limit: params.limit,
        offset: params.offset,
        after: params.after,
        countryIsos: params.countryIsos,
      });
      return heatmapRequest(`/api/v1/metrics/heatmap?${qs}`);
    },

    async searchStocksAndUniverse({ query, includeSectors, includeIndustries, sector }) {
      const out = {};
      const tasks = [];

      if (typeof query === "string" && query.trim().length >= 2) {
        tasks.push(
          request(`/api/v1/stocks/autocomplete?q=${encodeURIComponent(query.trim())}`).then(
            (res) => {
              out.suggestions = res?.data?.suggestions || res?.suggestions || [];
            }
          )
        );
      }

      if (includeSectors) {
        tasks.push(
          request("/api/v1/metrics/heatmap/sectors").then((res) => {
            out.sectors = res?.sectors || [];
          })
        );
      }

      if (includeIndustries) {
        const qs = sector ? `?sector=${encodeURIComponent(sector)}` : "";
        tasks.push(
          request(`/api/v1/metrics/heatmap/industries${qs}`).then((res) => {
            out.industries = res?.industries || [];
          })
        );
      }

      await Promise.all(tasks);
      return out;
    },

    async getMetricPeerEvidence({ metric, groupBy = "sector", groupName, sector }) {
      if (groupName) {
        const qs = toQuery({ metric, groupBy, groupName, sector });
        return request(`/api/v1/metrics/heatmap/peer-evidence?${qs}`);
      }
      const qs = toQuery({ metric, groupBy, sector });
      return request(`/api/v1/metrics/heatmap/peer-coverage?${qs}`);
    },

    async getCompanyDeepDive({ symbols, sections }) {
      const qs = toQuery({
        sections: Array.isArray(sections) && sections.length ? sections : undefined,
      });
      const suffix = qs ? `?${qs}` : "";
      const companies = await Promise.all(
        symbols.map(async (symbol) => {
          try {
            const payload = await request(`/api/v1/stocks/${encodeURIComponent(symbol)}${suffix}`);
            return payload?.data || payload;
          } catch (error) {
            return { symbol, error: error.message };
          }
        })
      );
      return { companies };
    },

    async getCompanyDisclosures({ symbol, companyKey, region, limit, publishedAfter }) {
      const query = { symbol, companyKey, region, limit, publishedAfter };
      const qs = toQuery(query);
      try {
        const payload = await readWithRetry(
          () =>
            request(`/api/v1/agent/disclosures?${qs}`, {}, { timeoutMs: MARKET_READ_TIMEOUT_MS }),
          { route: "disclosures", symbol: symbol || null, sleep }
        );
        return { ...payload, transport: payload?.transport || "stocks-api" };
      } catch (apiError) {
        const transportReason =
          apiError?.reason ||
          (apiError?.name === "TimeoutError" ? "api_timeout" : "api_unavailable");
        logger.business("[agent] disclosure-access", {
          symbol: symbol || null,
          company: companyKey || null,
          region: region || null,
          transport: "stocks-api",
          reason: "disclosure_api_unreachable",
          transportReason,
          statusCode: apiError?.statusCode ?? null,
          message: apiError?.message || String(apiError),
          unreachable: [],
        });
        return unreachableDisclosureRead(query, {
          message: apiError?.message || String(apiError),
          statusCode: apiError?.statusCode ?? null,
          transportReason,
        });
      }
    },

    async screenEtfs(query) {
      const qs = toQuery(query);
      return request(`/api/v1/etf/screener?${qs}`);
    },

    async screenEtfHeatmap(query = {}) {
      if (query.onlyMeta) {
        return request("/api/v1/etf/heatmap/meta");
      }
      const qs = toQuery({
        metrics: query.metrics,
        labels: query.labels,
        universeLabels: query.universeLabels,
        excludeLabels: query.excludeLabels,
        onlyComplete: query.onlyComplete,
      });
      return request(`/api/v1/etf/heatmap?${qs}`);
    },

    async getMarketIndexesStatus({ marketCode, includeHistory }) {
      if (marketCode) {
        return request(
          `/api/v1/indexes/markets/${encodeURIComponent(String(marketCode).toUpperCase())}`
        );
      }
      const markets = await request("/api/v1/indexes/markets/all");
      if (includeHistory) return markets;
      if (!Array.isArray(markets)) return markets;
      return markets.map((market) => ({
        ...market,
        indexes: Array.isArray(market.indexes)
          ? market.indexes.map((idx) => ({ ...idx, dailyPoints: [] }))
          : [],
      }));
    },

    // Market reads: the same contract as `createDbMarketReader`, served by the stocks API.
    async readOpportunityIndex(exchanges) {
      const body = await postJson(`${MARKET_PATH}/opportunity-index`, {
        exchanges,
      });
      return Array.isArray(body?.docs) ? body.docs : [];
    },

    async readDossierLines(symbol) {
      const body = await request(`${MARKET_PATH}/dossier/${encodeURIComponent(symbol)}`);
      return Array.isArray(body?.dossierLines) ? body.dossierLines : [];
    },

    async readIndexTouched(symbol) {
      const body = await request(`${MARKET_PATH}/index-touch/${encodeURIComponent(symbol)}`);
      return body?.index || null;
    },

    async readSeatReadings(symbols, { etfLabels = {} } = {}) {
      const body = await postJson(`${MARKET_PATH}/seat-readings`, {
        symbols,
        etfLabels,
      });
      return body?.readings || {};
    },

    /** Names worth one live quote on these exchanges. Throws when the API cannot answer. */
    async readShockWatch(exchanges) {
      const body = await readWithRetry(
        () =>
          postJson(
            `${MARKET_PATH}/shock-watch`,
            { exchanges },
            { timeoutMs: MARKET_READ_TIMEOUT_MS }
          ),
        { route: "shock-watch", sleep }
      );
      if (!Array.isArray(body?.rows)) throw new Error("shock_watch_malformed: no rows in answer");
      return body.rows;
    },

    async readShadowComposites(symbols) {
      const body = await postJson(`${MARKET_PATH}/shadow-composites`, {
        symbols,
      });
      return body?.composites || {};
    },
  };
}
