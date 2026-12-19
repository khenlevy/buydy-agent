import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createApiDataProvider } from "../../src/providers/createApiDataProvider.js";
import {
  fetchHeatmapPool,
  AGENT_SCREEN_MAX_PAGES,
} from "../../src/tools/stockScreen/fetchHeatmapPool.js";

const okJson = (body) => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify(body),
});

describe("heatmap requests protect stocks-api (OOM-killed 16 times on 2026-12-09)", () => {
  it("runs heatmap requests one at a time with the configured rest between them", async () => {
    const events = [];
    const sleeps = [];
    let inFlight = 0;
    const provider = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      heatmapGapMs: 60_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchFn: async (url) => {
        inFlight += 1;
        assert.equal(inFlight, 1, "never two heatmap requests at once");
        events.push(url);
        await new Promise((resolve) => setImmediate(resolve));
        inFlight -= 1;
        return okJson({ companies: [] });
      },
    });
    await Promise.all([
      provider.screenStocksHeatmap({ limit: 10 }),
      provider.screenStocksHeatmap({ limit: 20 }),
    ]);
    assert.equal(events.length, 2);
    assert.equal(sleeps.length, 1);
    assert.ok(sleeps[0] > 59_000 && sleeps[0] <= 60_000);
  });

  it("names a timeout screen_timeout, never 'fetch failed'", async () => {
    const provider = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      heatmapTimeoutMs: 75_000,
      fetchFn: async () => {
        const err = new Error("The operation was aborted due to timeout");
        err.name = "TimeoutError";
        throw err;
      },
    });
    await assert.rejects(provider.screenStocksHeatmap({ limit: 5 }), (err) => {
      assert.equal(err.reason, "screen_timeout");
      assert.match(
        err.message,
        /^screen_timeout: GET \/api\/v1\/metrics\/heatmap \(no answer in 75s\)$/,
      );
      return true;
    });
  });

  it("names a dropped connection api_unavailable with its cause code", async () => {
    const provider = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      fetchFn: async () => {
        const err = new TypeError("fetch failed");
        err.cause = { code: "ECONNRESET" };
        throw err;
      },
    });
    await assert.rejects(provider.screenStocksHeatmap({ limit: 5 }), (err) => {
      assert.equal(err.reason, "api_unavailable");
      assert.match(
        err.message,
        /^api_unavailable: GET \/api\/v1\/metrics\/heatmap \(ECONNRESET\)$/,
      );
      return true;
    });
  });

  it("a full-pool screen walks offset pages up to the cap and reports a partial pool", async () => {
    assert.equal(AGENT_SCREEN_MAX_PAGES, 10);
    let calls = 0;
    const offsets = [];
    const provider = {
      screenStocksHeatmap: async ({ offset, after }) => {
        assert.equal(
          after,
          undefined,
          "offset paging: the after cursor costs ~45 s a page",
        );
        offsets.push(offset);
        calls += 1;
        return {
          companies: [{ symbol: `A${calls}.US` }, { symbol: `B${calls}.US` }],
          pagination: { total: 30347, hasMore: true },
        };
      },
    };
    const plan = {
      fullPool: true,
      fetchLimit: 4000,
      groupBy: "sector",
      metrics: [],
      completeMetrics: [],
      visibleMetrics: [],
      onlyComplete: false,
      filterSpec: { includeCountryIsos: [] },
    };
    const out = await fetchHeatmapPool(provider, plan, { maxPages: 3 });
    assert.equal(calls, 3);
    assert.deepEqual(offsets, [0, 2, 4]);
    assert.equal(out.merged.length, 6);
    assert.deepEqual(
      {
        reason: out.poolPartial.reason,
        rowsRead: out.poolPartial.rowsRead,
        total: out.poolPartial.universeTotal,
      },
      { reason: "screen_page_cap", rowsRead: 6, total: 30347 },
    );
  });
});
