import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ETF_COUNTRY_MARKETS } from "../../src/metrics/etfCountryMarkets.js";
import {
  ETF_SCREENER_COUNTRY_VIEW_IDS,
  ETF_SYSTEM_EARTH_VIEW_ID,
  ETF_SYSTEM_GEO_LOSERS_VIEW_ID,
  ETF_SYSTEM_METALS_VIEW_ID,
  ETF_SYSTEM_PE_DIV_LOW_VIEW_ID,
  ETF_SYSTEM_SEMICONDUCTORS_VIEW_ID,
  ETF_SYSTEM_TOP_BOND_DIV_VIEW_ID,
  ETF_SYSTEM_TOP_LOSERS_VIEW_ID,
  ETF_SYSTEM_VIEW_IDS,
  buildEtfScreenerSystemViewPublic,
  isDefaultSystemEtfViewId,
  isEtfScreenerCountryViewId,
  isSystemEtfViewId,
} from "../../src/metrics/etfScreenerViews.js";

describe("etfScreenerViews system presets", () => {
  it("keeps thematic views first, then one view per tracked country", () => {
    assert.deepEqual(ETF_SYSTEM_VIEW_IDS.slice(0, 7), [
      ETF_SYSTEM_TOP_LOSERS_VIEW_ID,
      ETF_SYSTEM_TOP_BOND_DIV_VIEW_ID,
      ETF_SYSTEM_GEO_LOSERS_VIEW_ID,
      ETF_SYSTEM_METALS_VIEW_ID,
      ETF_SYSTEM_EARTH_VIEW_ID,
      ETF_SYSTEM_SEMICONDUCTORS_VIEW_ID,
      ETF_SYSTEM_PE_DIV_LOW_VIEW_ID,
    ]);
    assert.equal(ETF_SCREENER_COUNTRY_VIEW_IDS.length, ETF_COUNTRY_MARKETS.length);
    assert.deepEqual(ETF_SYSTEM_VIEW_IDS.slice(7), [...ETF_SCREENER_COUNTRY_VIEW_IDS]);
  });

  it("marks only Top Losers as the default landing view", () => {
    assert.equal(isDefaultSystemEtfViewId(ETF_SYSTEM_TOP_LOSERS_VIEW_ID), true);
    assert.equal(isDefaultSystemEtfViewId(ETF_SYSTEM_METALS_VIEW_ID), false);
    assert.equal(isDefaultSystemEtfViewId(ETF_SYSTEM_PE_DIV_LOW_VIEW_ID), false);
  });

  it("Earth, Metals, and P/E DIV LOW match saved user theme loser configs", () => {
    const earth = buildEtfScreenerSystemViewPublic(ETF_SYSTEM_EARTH_VIEW_ID);
    assert.equal(earth.name, "Earth");
    assert.deepEqual(earth.labels, ["rare-earth"]);
    assert.deepEqual(earth.columns, [
      "DistanceFrom1YLow",
      "PriceChange1Y",
      "DistanceFrom9MLow",
      "PriceChange9M",
      "peRatio",
      "dividendYield",
    ]);
    assert.deepEqual(earth.sorts, [
      { field: "DistanceFrom1YLow", order: "asc" },
      { field: "dividendYield", order: "asc" },
    ]);

    const metals = buildEtfScreenerSystemViewPublic(ETF_SYSTEM_METALS_VIEW_ID);
    assert.deepEqual(metals.labels, ["rare-metals"]);

    const semis = buildEtfScreenerSystemViewPublic(ETF_SYSTEM_SEMICONDUCTORS_VIEW_ID);
    assert.equal(semis.name, "Semiconductors");
    assert.deepEqual(semis.labels, ["semiconductors"]);
    assert.deepEqual(semis.columns, earth.columns);
    assert.deepEqual(semis.sorts, earth.sorts);
    assert.ok(semis.excludeLabels.includes("leveraged"));
    assert.equal(semis.filters[0].value, 500_000_000);

    const peDivLow = buildEtfScreenerSystemViewPublic(ETF_SYSTEM_PE_DIV_LOW_VIEW_ID);
    assert.equal(peDivLow.name, "P/E DIV LOW");
    assert.deepEqual(peDivLow.labels, []);
    assert.ok(peDivLow.excludeLabels.includes("bonds"));
  });

  it("Germany is a country book ranked like the stock country views", () => {
    const germany = buildEtfScreenerSystemViewPublic(
      "__system:etf-screener-germany__",
    );
    assert.equal(germany.name, "Germany");
    assert.equal(germany.countryIso, "DE");
    assert.deepEqual(germany.labels, ["germany"]);
    assert.deepEqual(germany.excludeLabels, ["leveraged"]);
    assert.equal(germany.sorts[0].field, "DistanceFrom1YLow");
    assert.equal(germany.sorts[0].order, "asc");
    assert.equal(germany.filters[0].value, 10_000_000);
    assert.equal(isEtfScreenerCountryViewId(germany.id), true);
  });

  it("United States drops other country tags so the US label is not the whole catalog", () => {
    const us = buildEtfScreenerSystemViewPublic(
      "__system:etf-screener-united-states__",
    );
    assert.equal(us.countryIso, "US");
    assert.ok(us.excludeLabels.includes("china"));
    assert.ok(us.excludeLabels.includes("global"));
    assert.equal(us.excludeLabels.includes("us"), false);
  });

  it("recognizes all system view ids", () => {
    for (const viewId of ETF_SYSTEM_VIEW_IDS) {
      assert.equal(isSystemEtfViewId(viewId), true);
    }
  });
});
