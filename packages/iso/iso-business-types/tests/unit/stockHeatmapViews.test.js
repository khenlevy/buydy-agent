import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  STOCK_HEATMAP_ALLIED_URANIUM_VIEW_ID,
  STOCK_HEATMAP_COUNTRY_VIEW_IDS,
  STOCK_HEATMAP_EX_US_BANKS_VIEW_ID,
  STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID,
  STOCK_HEATMAP_SEMICONDUCTORS_VIEW_ID,
  STOCK_HEATMAP_SYSTEM_VIEWS_RAW,
  STOCK_HEATMAP_SYSTEM_VIEW_IDS,
  STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
  STOCK_HEATMAP_TOP_TRIAGE_6M_VIEW_ID,
  buildStockHeatmapSystemViewPublic,
  getStockHeatmapSystemViewFetchPlan,
  getSystemStockHeatmapViewSlug,
  isSystemStockHeatmapViewId,
  normalizeStockHeatmapViewPayload,
  resolveSystemStockHeatmapViewId,
} from "../../src/stockHeatmapViews.js";

describe("stockHeatmapViews — registry", () => {
  it("keeps the built-in view order, with country views last", () => {
    assert.deepEqual(STOCK_HEATMAP_SYSTEM_VIEW_IDS.slice(0, 3), [
      STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
      STOCK_HEATMAP_TOP_TRIAGE_6M_VIEW_ID,
      "__system:stock-heatmap-defiant-losers__",
    ]);
    assert.equal(STOCK_HEATMAP_SYSTEM_VIEW_IDS.length, 16 + STOCK_HEATMAP_COUNTRY_VIEW_IDS.length);
    assert.deepEqual(STOCK_HEATMAP_SYSTEM_VIEW_IDS.slice(-STOCK_HEATMAP_COUNTRY_VIEW_IDS.length), [
      ...STOCK_HEATMAP_COUNTRY_VIEW_IDS,
    ]);
  });

  it("builds allied and semiconductor views with their own scope", () => {
    const uranium = STOCK_HEATMAP_SYSTEM_VIEWS_RAW[STOCK_HEATMAP_ALLIED_URANIUM_VIEW_ID];
    assert.equal(uranium.sectors, null);
    assert.deepEqual([...uranium.excludeListingExchanges, ...uranium.excludeCountryIsos], []);
    assert.equal(uranium.industryOrNameKeywords, true);
    assert.equal(uranium.rankWithinView, true);
    const banks = STOCK_HEATMAP_SYSTEM_VIEWS_RAW[STOCK_HEATMAP_EX_US_BANKS_VIEW_ID];
    assert.deepEqual([...banks.excludeCountryIsos], ["US"]);
    assert.equal(banks.rankWithinView, false);
    const semis = STOCK_HEATMAP_SYSTEM_VIEWS_RAW[STOCK_HEATMAP_SEMICONDUCTORS_VIEW_ID];
    assert.equal(semis.groupBy, "industry");
    assert.deepEqual(semis.includeCountryIsos, []);
  });
});

describe("stockHeatmapViews — id resolution", () => {
  it("resolves canonical ids, slugs, display names and the legacy alias", () => {
    assert.equal(
      resolveSystemStockHeatmapViewId(" Ex-US Banks "),
      STOCK_HEATMAP_EX_US_BANKS_VIEW_ID
    );
    assert.equal(
      resolveSystemStockHeatmapViewId("ALLIED-URANIUM"),
      STOCK_HEATMAP_ALLIED_URANIUM_VIEW_ID
    );
    assert.equal(resolveSystemStockHeatmapViewId("price-plunge"), STOCK_HEATMAP_TOP_LOSERS_VIEW_ID);
    assert.equal(resolveSystemStockHeatmapViewId("nope"), null);
    assert.equal(resolveSystemStockHeatmapViewId("  "), null);
    assert.equal(isSystemStockHeatmapViewId(STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID), true);
    assert.equal(getSystemStockHeatmapViewSlug(STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID), "top-losers");
    assert.equal(getSystemStockHeatmapViewSlug(null), "");
  });
});

describe("stockHeatmapViews — fetch plan and public view", () => {
  it("finds a plan by id or by the same column set, null for custom views", () => {
    const byId = getStockHeatmapSystemViewFetchPlan([], STOCK_HEATMAP_EX_US_BANKS_VIEW_ID);
    const columns = [...STOCK_HEATMAP_SYSTEM_VIEWS_RAW[STOCK_HEATMAP_TOP_LOSERS_VIEW_ID].columns];
    assert.equal(byId.viewId, STOCK_HEATMAP_EX_US_BANKS_VIEW_ID);
    assert.equal(
      getStockHeatmapSystemViewFetchPlan(columns.reverse()).viewId,
      STOCK_HEATMAP_TOP_LOSERS_VIEW_ID
    );
    assert.equal(getStockHeatmapSystemViewFetchPlan(["ROECurrent"], "custom"), null);
    assert.equal(getStockHeatmapSystemViewFetchPlan([], null), null);
  });

  it("builds the public view and rejects unknown ids", () => {
    const view = buildStockHeatmapSystemViewPublic(STOCK_HEATMAP_PRICE_PLUNGE_VIEW_ID);
    assert.equal(view.id, STOCK_HEATMAP_TOP_LOSERS_VIEW_ID);
    assert.equal(view.isDefault, true);
    assert.equal(view.autoRank, true);
    assert.ok(view.hiddenFetchMetrics.every((key) => !view.columns.includes(key)));
    assert.throws(
      () => buildStockHeatmapSystemViewPublic("x"),
      /Unknown system stock heatmap view: x/
    );
  });
});

describe("stockHeatmapViews — payload normalization", () => {
  it("sanitizes each field and keeps defaults", () => {
    const payload = normalizeStockHeatmapViewPayload({
      columns: [" a", "", 3],
      groupBy: "bad",
      sectors: [" X ", ""],
      priceRangeFilters: { "1Y": ["-5", 0], "6M": [1], "3M": [NaN, 1] },
      includeCountryIsos: null,
      weights: { a: "2", b: 0, " ": 3 },
      completeMetrics: "x",
      filters: [
        { field: " f ", op: " gte ", value: 1 },
        { field: "g", op: "bad", value: 1 },
        { field: "h", op: "eq" },
      ],
      sorts: [{ field: " s ", order: "asc" }, { field: "t" }, { field: " " }],
    });
    assert.deepEqual(payload.columns, [" a"]);
    assert.equal(payload.groupBy, "sector");
    assert.equal(payload.hideIncompleteRows, true);
    assert.deepEqual(payload.sectors, ["X"]);
    assert.equal(payload.industries, null);
    assert.deepEqual(payload.priceRangeFilters, { "1Y": [-5, 0] });
    assert.deepEqual(payload.includeCountryIsos, []);
    assert.deepEqual(payload.weights, { a: 2 });
    assert.equal(payload.completeMetrics, undefined);
    assert.deepEqual(payload.filters, [{ field: "f", op: "gte", value: 1 }]);
    assert.deepEqual(payload.sorts, [
      { field: "s", order: "asc" },
      { field: "t", order: "desc" },
    ]);
  });
});
