import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  ETF_CATALOG_EXCHANGE_CODES,
  ETF_CA_LISTED_UNIVERSE,
  ETF_LISTED_UNIVERSES,
  ETF_MARKETS,
  ETF_US_LISTED_UNIVERSE,
  buildCatalogLabelFlagsPatch,
  etfMarketForLabelId,
  etfMarketForSymbol,
  isAgentEligibleEtfSymbol,
  parseUsEtfCatalogFromSymbols,
  toMarketLabelIds,
  toTaxonomyLabelId,
} from "../../src/index.js";
import { ETF_METRIC_BANK_DEFINITIONS } from "../../src/metrics/etfMetricBankRegistry.js";

describe("ETF markets", () => {
  it("syncs US, Toronto and NEO, each to its own universe", () => {
    assert.deepEqual(ETF_CATALOG_EXCHANGE_CODES, ["US", "TO", "NEO"]);
    assert.deepEqual(ETF_LISTED_UNIVERSES, [ETF_US_LISTED_UNIVERSE, ETF_CA_LISTED_UNIVERSE]);
    assert.equal(etfMarketForSymbol("XEQT.TO")?.universe, ETF_CA_LISTED_UNIVERSE);
    assert.equal(etfMarketForSymbol("AENU.NEO")?.market, "CA");
    assert.equal(etfMarketForSymbol("VOO.US")?.universe, ETF_US_LISTED_UNIVERSE);
  });

  it("keeps Canadian labels apart from US ones", () => {
    assert.deepEqual(toMarketLabelIds(ETF_MARKETS.CA, ["bonds"]), ["ca:bonds"]);
    assert.deepEqual(toMarketLabelIds(ETF_MARKETS.US, ["bonds"]), ["bonds"]);
    assert.equal(etfMarketForLabelId("ca:bonds"), ETF_MARKETS.CA);
    assert.equal(etfMarketForLabelId("bonds"), ETF_MARKETS.US);
    assert.equal(toTaxonomyLabelId("ca:major-index"), "major-index");
    assert.equal(buildCatalogLabelFlagsPatch(["ca:major-index"]).isMajorIndexLike, true);
  });

  it("takes only CAD units into the Canadian catalog", () => {
    const rows = parseUsEtfCatalogFromSymbols(
      [
        { Code: "XEQT", Type: "ETF", Currency: "CAD", Name: "iShares Core Equity" },
        { Code: "BGU-U", Type: "ETF", Currency: "USD", Name: "USD units" },
        { Code: "BCCC-U", Type: "ETF", Currency: "CAD", Name: "labelled CAD, USD units" },
        { Code: "ZUS-V", Type: "ETF", Currency: "USD", Name: "USD without -U" },
        { Code: "RY", Type: "Common Stock", Currency: "CAD", Name: "Royal Bank" },
      ],
      "TO"
    );
    assert.deepEqual(
      rows.map((r) => r.symbol),
      ["XEQT.TO"]
    );
  });

  it("leaves US rows as before, whatever their currency field says", () => {
    const rows = parseUsEtfCatalogFromSymbols(
      [
        { Code: "VOO", Type: "ETF", Currency: "USD" },
        { Code: "ODD", Type: "ETF", Currency: "" },
      ],
      "US"
    );
    assert.deepEqual(
      rows.map((r) => r.symbol),
      ["VOO.US", "ODD.US"]
    );
  });

  it("keeps Canadian ETFs out of the trading agent only", () => {
    assert.equal(isAgentEligibleEtfSymbol("VOO.US"), true);
    assert.equal(isAgentEligibleEtfSymbol("XEQT.TO"), false);
    assert.equal(isAgentEligibleEtfSymbol("AENU.NEO"), false);
  });

  it("names only real metric bank ids as unsupported in Canada", () => {
    const ids = new Set(ETF_METRIC_BANK_DEFINITIONS.map((d) => d.metricId));
    for (const id of ETF_MARKETS.CA.unsupportedMetricIds) {
      assert.ok(ids.has(id), `${id} is not a metric bank id`);
    }
  });
});
