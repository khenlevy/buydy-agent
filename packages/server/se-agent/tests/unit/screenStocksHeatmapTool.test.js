import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createScreenStocksHeatmapTool } from "../../src/tools/screenStocksHeatmap.js";

const company = (symbol, pct, extra = {}) => ({
  symbol,
  sector: "Tech",
  industry: "Soft",
  metrics: { ValuationDCF_Upside: 0.6, FCFYieldCurrent: 0.05 },
  percentiles: { ValuationDCF_Upside: pct, FCFYieldCurrent: pct },
  ...extra,
});

function provider(pages, calls) {
  let index = 0;
  return {
    screenStocksHeatmap: async (args) => {
      calls.push(args);
      const page = pages[Math.min(index, pages.length - 1)];
      index += 1;
      return structuredClone(page);
    },
  };
}

const PAGE_1 = {
  companies: [
    company("AAPL.US", 0.9),
    company("ABCDF.US", 0.8),
    company("NULL.US", null),
    company("OTC1.US", 0.5, { exchange: "PINK" }),
  ],
  pagination: { total: 6, hasMore: true },
};
const PAGE_2 = {
  companies: [company("MSFT.US", 0.6), company("AAPL.US", 0.9)],
  pagination: { total: 6, hasMore: false },
};

describe("screen_stocks_heatmap tool", () => {
  it("reports the partial pool when the page cap cuts the walk short", async () => {
    const calls = [];
    const tool = createScreenStocksHeatmapTool(provider([PAGE_1, PAGE_2], calls), {
      maxPages: 1,
    });
    const result = await tool.execute({ metrics: ["FCFYieldCurrent"] }, {});
    assert.equal(calls.length, 1);
    assert.equal(calls[0].limit, 4000);
    assert.deepEqual(
      {
        reason: result.poolPartial.reason,
        rowsRead: result.poolPartial.rowsRead,
      },
      { reason: "screen_page_cap", rowsRead: 4 }
    );
  });

  it("fetches the next offset page, drops OTC, and ranks the whole pool", async () => {
    const calls = [];
    const tool = createScreenStocksHeatmapTool(provider([PAGE_1, PAGE_2], calls));
    const result = await tool.execute({ metrics: ["FCFYieldCurrent"] }, {});
    assert.equal(calls.length, 2);
    assert.equal(calls[0].limit, 4000);
    assert.equal(calls[0].offset, 0);
    assert.equal(calls[1].offset, 4);
    assert.equal(calls[1].limit, 2);
    assert.equal(result.poolPartial, null);
    assert.equal(calls[0].groupBy, "sector");
    assert.ok(calls[0].metrics.includes("ValuationDCF_Upside"));
    const ranked = result.rankOrder.map((row) => row.symbol);
    assert.ok(!ranked.includes("OTC1.US"));
    assert.ok(!ranked.includes("ABCDF.US"));
    assert.deepEqual(ranked, ["AAPL.US", "MSFT.US", "NULL.US"]);
    assert.equal(result.viewIdPinned, false);
  });

  it("drops a duplicate listing and keeps the company's main listing", async () => {
    const page = {
      companies: [
        company("AAPL.US", 0.9),
        company("APC.F", 0.95, { listingRole: { isPrimary: false, primarySymbol: "AAPL.US" } }),
      ],
      pagination: { total: 2, hasMore: false },
    };
    const tool = createScreenStocksHeatmapTool(provider([page], []));
    const result = await tool.execute({ metrics: ["FCFYieldCurrent"] }, {});
    assert.deepEqual(
      result.rankOrder.map((row) => row.symbol),
      ["AAPL.US"]
    );
  });

  it("keeps an unscored name's standing null instead of coercing it to zero", async () => {
    const tool = createScreenStocksHeatmapTool(provider([PAGE_1, PAGE_2], []), {
      maxPages: 2,
    });
    const result = await tool.execute({ metrics: ["FCFYieldCurrent"] }, {});
    const unscored = result.rankOrder.find((row) => row.symbol === "NULL.US");
    assert.ok(unscored);
    assert.equal(unscored.standing, null);
  });

  it("uses one page and the requested limit for an unranked unfiltered screen", async () => {
    const calls = [];
    const tool = createScreenStocksHeatmapTool(provider([PAGE_1], calls));
    await tool.execute({ rank: false, limit: 99, metrics: ["FCFYieldCurrent"] }, {});
    assert.equal(calls.length, 1);
    assert.equal(calls[0].limit, 25);
  });

  it("drops invalid metric ids and adds filter fields to the fetch set", async () => {
    const calls = [];
    const tool = createScreenStocksHeatmapTool(provider([PAGE_2], calls));
    await tool.execute(
      {
        metrics: ["bogus", "FCFYieldCurrent"],
        filters: [
          { field: "PriceToEarningsCurrent", op: "lte", value: 18 },
          { field: "sector", op: "eq", value: "Tech" },
        ],
        onlyComplete: true,
        groupBy: "industry",
        groupName: "Soft",
      },
      {}
    );
    const args = calls[0];
    assert.ok(!args.metrics.includes("bogus"));
    assert.ok(args.metrics.includes("PriceToEarningsCurrent"));
    assert.ok(!args.metrics.includes("sector"));
    assert.equal(args.groupBy, "industry");
    assert.equal(args.groupName, "Soft");
    assert.equal(args.onlyComplete, true);
    assert.deepEqual(args.completeMetrics, ["FCFYieldCurrent"]);
  });

  it("loads the view plan for a built-in view and strips avoided symbols", async () => {
    const calls = [];
    const tool = createScreenStocksHeatmapTool(provider([PAGE_1, PAGE_2], calls));
    const result = await tool.execute(
      { viewId: "top-triage-6m" },
      { traderPolicy: { avoidSymbols: ["MSFT.US"], pinHeatmapView: true } }
    );
    assert.equal(result.viewId, "top-triage-6m");
    assert.ok(!result.rankOrder.some((row) => row.symbol === "MSFT.US"));
    assert.equal(result.viewIdPinned, true);
    assert.ok(Array.isArray(result.triageRows));
  });

  it("requires the provider method", async () => {
    await assert.rejects(
      createScreenStocksHeatmapTool({}).execute({}, {}),
      /missing screenStocksHeatmap/
    );
  });
});

describe("screen_stocks_heatmap full pool paging", () => {
  it("walks offset pages at the API cap up to the configured page cap", async () => {
    const universe = Array.from({ length: 9000 }, (_, i) => `S${String(i).padStart(5, "0")}.US`);
    const walk = async (options) => {
      const calls = [];
      const tool = createScreenStocksHeatmapTool(
        {
          screenStocksHeatmap: async ({ limit, offset }) => {
            calls.push({ limit, offset });
            const rows = universe.slice(offset, offset + Math.min(limit, 4000));
            return {
              companies: rows.map((s) => company(s, 0.5)),
              pagination: {
                ...(offset ? {} : { total: universe.length }),
                hasMore: offset + rows.length < universe.length,
              },
            };
          },
        },
        options
      );
      await tool.execute({ metrics: ["FCFYieldCurrent"] }, {});
      return calls.map((c) => `${c.offset}+${c.limit}`);
    };
    assert.deepEqual(await walk(), ["0+4000", "4000+4000", "8000+1000"]);
    assert.deepEqual(await walk({ maxPages: 2 }), ["0+4000", "4000+4000"]);
  });
});
