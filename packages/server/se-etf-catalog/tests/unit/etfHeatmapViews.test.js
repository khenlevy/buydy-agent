import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ETF_COUNTRY_MARKETS } from "../../src/metrics/etfCountryMarkets.js";
import {
  ETF_HEATMAP_COUNTRY_VIEW_IDS,
  ETF_HEATMAP_SYSTEM_BONDS_VIEW_ID,
  ETF_HEATMAP_SYSTEM_CLO_VIEW_ID,
  ETF_HEATMAP_SYSTEM_CRYPTO_VIEW_ID,
  ETF_HEATMAP_SYSTEM_DEFAULT_VIEW_ID,
  ETF_HEATMAP_SYSTEM_EARTH_VIEW_ID,
  ETF_HEATMAP_SYSTEM_HOUSING_VIEW_ID,
  ETF_HEATMAP_SYSTEM_METALS_VIEW_ID,
  ETF_HEATMAP_SYSTEM_SEMICONDUCTORS_VIEW_ID,
  ETF_HEATMAP_SYSTEM_UTILITIES_VIEW_ID,
  ETF_HEATMAP_SYSTEM_AGENT_BUYBACK_VIEW_ID,
  ETF_HEATMAP_SYSTEM_VIEWS_RAW,
  ETF_HEATMAP_SYSTEM_VIEW_IDS,
  buildEtfHeatmapSystemViewPublic,
  isDefaultSystemEtfHeatmapViewId,
  isEtfHeatmapCountryViewId,
  isSystemEtfHeatmapViewId,
} from "../../src/metrics/etfHeatmapViews.js";

describe("etfHeatmapViews system presets", () => {
  it("keeps thematic views first, then one view per tracked country", () => {
    assert.deepEqual(ETF_HEATMAP_SYSTEM_VIEW_IDS.slice(0, 10), [
      ETF_HEATMAP_SYSTEM_DEFAULT_VIEW_ID,
      ETF_HEATMAP_SYSTEM_BONDS_VIEW_ID,
      ETF_HEATMAP_SYSTEM_HOUSING_VIEW_ID,
      ETF_HEATMAP_SYSTEM_CRYPTO_VIEW_ID,
      ETF_HEATMAP_SYSTEM_EARTH_VIEW_ID,
      ETF_HEATMAP_SYSTEM_METALS_VIEW_ID,
      ETF_HEATMAP_SYSTEM_SEMICONDUCTORS_VIEW_ID,
      ETF_HEATMAP_SYSTEM_CLO_VIEW_ID,
      ETF_HEATMAP_SYSTEM_UTILITIES_VIEW_ID,
      ETF_HEATMAP_SYSTEM_AGENT_BUYBACK_VIEW_ID,
    ]);
    assert.equal(ETF_HEATMAP_COUNTRY_VIEW_IDS.length, ETF_COUNTRY_MARKETS.length);
    assert.deepEqual(
      ETF_HEATMAP_SYSTEM_VIEW_IDS.slice(10),
      [...ETF_HEATMAP_COUNTRY_VIEW_IDS],
    );
  });

  it("marks only Income as the default landing view", () => {
    assert.equal(
      isDefaultSystemEtfHeatmapViewId(ETF_HEATMAP_SYSTEM_DEFAULT_VIEW_ID),
      true,
    );
    assert.equal(
      isDefaultSystemEtfHeatmapViewId(ETF_HEATMAP_SYSTEM_BONDS_VIEW_ID),
      false,
    );
    assert.equal(
      isDefaultSystemEtfHeatmapViewId(ETF_HEATMAP_SYSTEM_EARTH_VIEW_ID),
      false,
    );
  });

  it("uses lean thematic columns and sorts per view", () => {
    const housing = ETF_HEATMAP_SYSTEM_VIEWS_RAW[ETF_HEATMAP_SYSTEM_HOUSING_VIEW_ID];
    assert.deepEqual(housing.labels, ["homebuilders"]);
    assert.equal(housing.columns.length, 4);
    assert.equal(housing.sorts.length, 3);

    const crypto = ETF_HEATMAP_SYSTEM_VIEWS_RAW[ETF_HEATMAP_SYSTEM_CRYPTO_VIEW_ID];
    assert.deepEqual(crypto.labels, ["crypto"]);
    assert.deepEqual(crypto.columns, [
      "marketCap",
      "PriceChange1Y",
      "DistanceFrom1YLow",
      "etfExpenseRatio",
    ]);
    assert.equal(crypto.sorts[2].field, "etfExpenseRatio");
    assert.equal(crypto.sorts[2].order, "asc");
  });

  it("Bonds mirrors Income but includes bonds label instead of dividend", () => {
    const income = ETF_HEATMAP_SYSTEM_VIEWS_RAW[ETF_HEATMAP_SYSTEM_DEFAULT_VIEW_ID];
    const bonds = ETF_HEATMAP_SYSTEM_VIEWS_RAW[ETF_HEATMAP_SYSTEM_BONDS_VIEW_ID];
    assert.deepEqual(bonds.columns, income.columns);
    assert.deepEqual(bonds.sorts, income.sorts);
    assert.deepEqual(bonds.filters, income.filters);
    assert.deepEqual(bonds.labels, ["bonds"]);
    assert.equal(bonds.excludeLabels.includes("bonds"), false);
    assert.equal(bonds.excludeLabels.includes("dividend"), false);
  });

  it("Earth and Metals use saved user theme label filters", () => {
    const earth = buildEtfHeatmapSystemViewPublic(ETF_HEATMAP_SYSTEM_EARTH_VIEW_ID);
    assert.equal(earth.name, "Earth");
    assert.deepEqual(earth.labels, ["rare-earth"]);
    assert.ok(earth.excludeLabels.includes("leveraged"));

    const metals = buildEtfHeatmapSystemViewPublic(ETF_HEATMAP_SYSTEM_METALS_VIEW_ID);
    assert.deepEqual(metals.labels, ["rare-metals"]);

    const semis = buildEtfHeatmapSystemViewPublic(ETF_HEATMAP_SYSTEM_SEMICONDUCTORS_VIEW_ID);
    assert.equal(semis.name, "Semiconductors");
    assert.deepEqual(semis.labels, ["semiconductors"]);
    assert.deepEqual(semis.columns, earth.columns);
    assert.deepEqual(semis.sorts, earth.sorts);
    assert.ok(semis.excludeLabels.includes("leveraged"));
  });

  it("Japan matches the screener country book on the heatmap", () => {
    const japan = buildEtfHeatmapSystemViewPublic("__system:etf-heatmap-japan__");
    assert.equal(japan.name, "Japan");
    assert.equal(japan.countryIso, "JP");
    assert.deepEqual(japan.labels, ["japan"]);
    assert.equal(japan.sorts[0].field, "DistanceFrom1YLow");
    assert.equal(japan.sorts[0].order, "desc");
    assert.equal(japan.hideIncompleteRows, false);
    assert.equal(isEtfHeatmapCountryViewId(japan.id), true);
  });

  it("recognizes all system view ids", () => {
    for (const viewId of ETF_HEATMAP_SYSTEM_VIEW_IDS) {
      assert.equal(isSystemEtfHeatmapViewId(viewId), true);
    }
  });
});
