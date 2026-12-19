import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadSeatLiquidityBySymbol } from "../../src/decisions/seatLiquidity.js";
import { passesSeatLiquidityGate } from "../../src/decisions/liquidity.js";
import { keepBestOpportunities } from "../../src/journal/opportunitySlate.js";

/** Documents carry the stored shape: readings sit under `metrics`, not at the top level. */
function dbWith(metrics, caps, fxRates = {}, fundBank = {}) {
  return {
    collection(name) {
      if (name in fundBank) {
        return {
          find() {
            return { toArray: async () => fundBank[name] };
          },
        };
      }
      if (name === "exchanges") {
        return {
          async findOne(filter) {
            const currency = Object.keys(filter)[0].split(".")[1];
            const rate = fxRates[currency];
            return rate ? { fxRates: { [currency]: { rate } } } : null;
          },
        };
      }
      if (name === "metrics") {
        return {
          find() {
            return { toArray: async () => metrics };
          },
        };
      }
      return {
        aggregate() {
          return { toArray: async () => caps };
        },
      };
    },
  };
}

describe("passesSeatLiquidityGate", () => {
  it("leaves an unstamped row and a missing seat size alone", () => {
    assert.equal(passesSeatLiquidityGate({ type: "stock", symbol: "A.US" }, 1000).ok, true);
    assert.equal(
      passesSeatLiquidityGate(
        { type: "stock", liquidityStamped: true, marketCapUsd: 10_000_000 },
        null
      ).ok,
      true
    );
  });

  it("treats a missing volume as unknown whatever the company's size (E57.F, B.SW)", () => {
    const row = { type: "stock", liquidityStamped: true, priceUsd: 0.5, marketCapUsd: 4.6e9 };
    assert.equal(passesSeatLiquidityGate(row, 1_000).reason, "liquidity_unknown");
  });

  it("rejects a thin ADV, a missing ADV at any size, and one share above the seat", () => {
    const seat = 1_000;
    assert.equal(
      passesSeatLiquidityGate(
        {
          type: "stock",
          liquidityStamped: true,
          averageDailyDollarVolume20Usd: 10_000,
          marketCapUsd: 50_000_000,
          priceUsd: 4,
        },
        seat
      ).reason,
      "liquidity_exceeded"
    );
    assert.equal(
      passesSeatLiquidityGate(
        {
          type: "stock",
          liquidityStamped: true,
          averageDailyDollarVolume20Usd: null,
          marketCapUsd: 150_000_000,
          priceUsd: 8,
        },
        seat
      ).reason,
      "liquidity_unknown"
    );
    assert.equal(
      passesSeatLiquidityGate(
        {
          type: "stock",
          liquidityStamped: true,
          averageDailyDollarVolume20Usd: 80_000_000,
          marketCapUsd: 40_000_000_000,
          priceUsd: 2_000,
        },
        seat
      ).reason,
      "EXCEEDS_LOT_BUDGET"
    );
    assert.equal(
      passesSeatLiquidityGate(
        {
          type: "stock",
          liquidityStamped: true,
          averageDailyDollarVolume20Usd: null,
          marketCapUsd: 2_000_000_000,
          priceUsd: 40,
        },
        seat
      ).reason,
      "liquidity_unknown"
    );
  });
});

describe("loadSeatLiquidityBySymbol", () => {
  it("stamps a stored ADV and cap, and skips a symbol with neither", async () => {
    const loaded = await loadSeatLiquidityBySymbol(
      dbWith(
        [
          {
            symbol: "VOD.LSE",
            metrics: {
              AverageDailyDollarVolume20Usd: 25_000_000,
              valuationDCF: {
                fairValue: 100,
                upsidePct: 0.25,
                metadata: { currency: "USD", priceCurrency: "USD" },
              },
            },
          },
        ],
        [{ exchangeCode: "LSE", code: "VOD", cap: 2_000_000_000 }]
      ),
      ["VOD.LSE", "MISSING.US"]
    );
    assert.equal(loaded["VOD.LSE"].averageDailyDollarVolume20Usd, 25_000_000);
    assert.equal(loaded["VOD.LSE"].marketCapUsd, 2_000_000_000);
    assert.equal(loaded["VOD.LSE"].priceUsd, 80);
    assert.equal(loaded["MISSING.US"], undefined);
  });

  it("prices a listing whose valuation has no USD rate from the exchange rates", async () => {
    const doc = {
      symbol: "ERO.TO",
      metrics: {
        valuationDCF: {
          fairValue: 30,
          quoteFairValue: 30,
          upsidePct: 0.5,
          range: { low: 25, high: 36 },
          metadata: {
            currency: "CAD",
            sourceCurrency: "CAD",
            statementCurrency: "CAD",
            priceCurrency: "CAD",
            priceUnit: "major",
            quoteFxToUsd: null,
          },
        },
      },
    };
    const priced = await loadSeatLiquidityBySymbol(dbWith([doc], [], { CAD: 0.7 }), ["ERO.TO"]);
    assert.equal(priced["ERO.TO"].priceUsd, 14);
    const unpriced = await loadSeatLiquidityBySymbol(dbWith([doc], []), ["ERO.TO"]);
    assert.equal(unpriced["ERO.TO"].priceUsd, null);
  });
});

describe("seated readings refresh", () => {
  // Prod 2026-12-16: 2882B.TW was seated on Dec 15 and never researched again, so a duel
  // read its Dec 15 signs and named eight stored readings missing.
  it("rebuilds a seat's signs from its stored metrics document", async () => {
    const doc = {
      symbol: "2882B.TW",
      lastUpdated: new Date("2026-12-16T20:51:01Z"),
      metrics: {
        ROECurrent: 0.115,
        InterestCoverageCurrent: 1.6,
        DebtToEquityCurrent: null,
        percentiles: { sector: { ROECurrent: 0.45 }, industry: {} },
      },
    };
    const out = await loadSeatLiquidityBySymbol(dbWith([doc], []), ["2882B.TW"]);
    assert.equal(out["2882B.TW"].signs.ROECurrent, 0.115);
    assert.equal(out["2882B.TW"].signs["sector:ROECurrent"], 0.45);
    assert.equal("DebtToEquityCurrent" in out["2882B.TW"].signs, false);
    assert.equal(out["2882B.TW"].metricsAsOf, "2026-12-16T20:51:01.000Z");
  });

  it("replaces a seated row's signs and keeps its own liquidity stamp", () => {
    const seated = {
      symbol: "2882B.TW",
      type: "stock",
      signs: { DebtToEquityCurrent: 0, ROECurrent: 0.1 },
      liquidityStamped: true,
      averageDailyDollarVolume20Usd: 55_000,
    };
    const lookup = {
      "2882B.TW": {
        averageDailyDollarVolume20Usd: 1,
        signs: { ROECurrent: 0.115, InterestCoverageCurrent: 1.6 },
        metricsAsOf: "2026-12-16T20:51:01.000Z",
      },
    };
    const [row] = keepBestOpportunities([seated], [], "2026-12-16T21:00:00.000Z", {
      liquidityBySymbol: lookup,
    }).opportunities;
    assert.deepEqual(row.signs, { ROECurrent: 0.115, InterestCoverageCurrent: 1.6 });
    assert.equal(row.metricsAsOf, "2026-12-16T20:51:01.000Z");
    assert.equal(row.averageDailyDollarVolume20Usd, 55_000);
  });

  it("reads a flat document too, and gives a fund no stock readings", async () => {
    const flat = { symbol: "A.US", ROECurrent: 0.2 };
    const fund = { symbol: "F.US", instrumentType: "etf", metrics: { ROECurrent: 0.2 } };
    const noBank = { etf_metrics: [], etf_label_percentiles: [] };
    const out = await loadSeatLiquidityBySymbol(dbWith([flat, fund], [], {}, noBank), [
      "A.US",
      "F.US",
    ]);
    assert.equal(out["A.US"].signs.ROECurrent, 0.2);
    assert.equal(out["F.US"].signs, undefined);
  });

  // Prod 2026-12-17: FLTB.US still carried its Nov 2 signs, without 1Y return or holdings count.
  it("rebuilds a seated fund's signs from the fund metric bank and its seated label", async () => {
    const fund = { symbol: "FLTB.US", instrumentType: "etf", metrics: {} };
    const asOfDate = new Date("2026-12-17T00:00:00Z");
    const bank = {
      etf_metrics: [
        { symbol: "FLTB.US", metricId: "etfReturn1Y", value: 0.05, asOfDate },
        { symbol: "FLTB.US", metricId: "etfHoldingsCount", value: 412, asOfDate },
      ],
      etf_label_percentiles: [
        { symbol: "FLTB.US", labelId: "bonds", metricId: "etfReturn1Y", percentileScore: 0.6 },
        { symbol: "FLTB.US", labelId: "energy", metricId: "etfReturn1Y", percentileScore: 0.2 },
      ],
    };
    const out = await loadSeatLiquidityBySymbol(dbWith([fund], [], {}, bank), ["FLTB.US"], {
      etfLabels: { "FLTB.US": "bonds" },
    });
    assert.equal(out["FLTB.US"].signs.etfReturn1Y, 0.05);
    assert.equal(out["FLTB.US"].signs.etfHoldingsCount, 412);
    assert.equal(out["FLTB.US"].signs["label:etfReturn1Y"], 0.6);
    assert.equal(out["FLTB.US"].metricsAsOf, "2026-12-17T00:00:00.000Z");
  });

  it("fills a seat's blank liquidity numbers, and the gate then drops a thin name", () => {
    const seated = {
      symbol: "599A.F",
      type: "stock",
      signs: { ROECurrent: 0.1 },
      liquidityStamped: true,
      averageDailyDollarVolume20Usd: null,
      marketCapUsd: 10_000_000_000,
      priceUsd: null,
    };
    const keep = (adv) =>
      keepBestOpportunities([seated], [], "2026-12-16T21:00:00.000Z", {
        seatUsd: 1_000,
        liquidityBySymbol: {
          "599A.F": { averageDailyDollarVolume20Usd: adv, marketCapUsd: 1, priceUsd: 2 },
        },
      });
    const [row] = keep(5_000_000).opportunities;
    assert.equal(row.averageDailyDollarVolume20Usd, 5_000_000);
    assert.equal(row.marketCapUsd, 10_000_000_000);
    assert.equal(row.priceUsd, 2);
    const thin = keep(4_000);
    assert.deepEqual(thin.opportunities, []);
    assert.equal(thin.dropped[0].reason, "liquidity_exceeded");
  });

  it("replaces the valuation with the signs, including a withdrawn one", () => {
    const seated = {
      symbol: "A.US",
      type: "stock",
      signs: { ValuationDCF_Upside: 0.9 },
      dcfQuality: "HIGH",
      upsidePct: 0.9,
    };
    const [row] = keepBestOpportunities([seated], [], "2026-12-16T21:00:00.000Z", {
      liquidityBySymbol: {
        "A.US": { signs: { ROECurrent: 0.1 }, dcfQuality: "N/A", upsidePct: null },
      },
    }).opportunities;
    assert.equal(row.signs.ValuationDCF_Upside, undefined);
    assert.equal(row.dcfQuality, "N/A");
    assert.equal(row.upsidePct ?? null, null);
  });
});
