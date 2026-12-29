import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDbMarketReader } from "../../src/market/dbMarketReader.js";
import { listingFairValue } from "../../src/market/shockWatch.js";

function fakeDb(data, seen) {
  return {
    collection(name) {
      return {
        find(query) {
          seen.push({ name, query });
          const rows = data[name] || [];
          const chain = {
            sort: () => chain,
            limit: () => chain,
            toArray: async () => rows,
          };
          return chain;
        },
      };
    },
  };
}

describe("price-shock watchlist read", () => {
  it("serves fair value, ATR and broker identity per near-bar name, on the asked exchanges", async () => {
    const seen = [];
    const metric = (symbol, valuation) => ({
      symbol,
      metrics: {
        valuationDCF: { quality: "HIGH", upsidePct: 0.4, ...valuation },
        CashROECurrent: 0.2,
        CfoToNetIncomeCurrent: 1.1,
        FCFConversionCurrent: 0.9,
      },
    });
    const db = fakeDb(
      {
        metrics: [
          metric("AAA.US", { fairValue: 140 }),
          metric("BBB.XETRA", {
            fairValue: 99,
            metadata: { priceCurrency: "EUR" },
          }),
          metric("CCC.XETRA", {
            fairValue: 99,
            quoteFairValue: 90,
            metadata: { priceCurrency: "EUR" },
          }),
          metric("DDD.US", { fairValue: 50 }),
        ],
        fundamentals: [
          {
            symbol: "AAA.US",
            fundamentals: { General: { ISIN: "US0001", CurrencyCode: "USD" } },
          },
        ],
        technicals: [
          {
            symbol: "AAA.US",
            indicators: { atr: [{ date: "2026-12-28", value: 3 }] },
          },
          {
            symbol: "CCC.XETRA",
            indicators: { atr: [{ date: "2026-12-28", value: 2 }] },
          },
        ],
      },
      seen
    );
    const rows = await createDbMarketReader(db).readShockWatch(["us", "xetra", "us"]);
    assert.deepEqual(
      rows.map((r) => [r.symbol, r.fairValue, r.atr14, r.isin]),
      [
        ["AAA.US", 140, 3, "US0001"],
        ["CCC.XETRA", 90, 2, null],
      ],
      "a non-USD name without a native fair value, and a name without ATR, are left out"
    );
    assert.deepEqual(seen[0].query.exchange, { $in: ["US", "XETRA"] });
    assert.equal(seen[0].query["metrics.valuationDCF.quality"], "HIGH");
  });

  it("asks nothing without exchanges", async () => {
    const seen = [];
    const rows = await createDbMarketReader(fakeDb({}, seen)).readShockWatch([]);
    assert.deepEqual(rows, []);
    assert.equal(seen.length, 0);
  });

  it("never compares a USD fair value with a native price", () => {
    assert.equal(listingFairValue({ fairValue: 10, metadata: { priceCurrency: "NOK" } }), null);
    assert.equal(listingFairValue({ fairValuePerShare: 12 }), 12);
    assert.equal(listingFairValue({ fairValue: -1 }), null);
  });
});
