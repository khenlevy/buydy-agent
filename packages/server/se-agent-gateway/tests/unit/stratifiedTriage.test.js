import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buyBarPreGate } from "../../src/buyBarPreGate.js";
import { stratifiedIndexQueue, stratifiedTriage } from "../../src/stratifiedTriage.js";

function stock(symbol, sector, industry, loser) {
  return {
    symbol,
    sector,
    industry,
    dcfQuality: "HIGH",
    cashQuality: {
      quality: "HIGH",
      cashRoe: 0.12,
      cfoToNetIncome: 1.1,
      fcfConversion: 0.8,
      reasonCode: null,
    },
    raw: {
      ValuationDCF_Upside: 0.8,
      CashROECurrent: 0.12,
      CfoToNetIncomeCurrent: 1.1,
      FCFConversionCurrent: 0.8,
      LoserDislocationScore: loser,
      PriceChange6M: -0.2,
    },
    percentiles: {
      sector: {
        LoserDislocationScore: loser,
        PriceChange6M: 0.4,
        FCFYieldCurrent: 0.4,
        MultipleCompression1Y: 0.4,
        NetDebtToEBITDACurrent: 0.6,
      },
      industry: {},
    },
  };
}

describe("stratifiedTriage", () => {
  it("interleaves the first pick of each sector before the second", () => {
    const result = stratifiedTriage({
      rows: [
        stock("A1.US", "Alpha", "Soft", 0.9),
        stock("A2.US", "Alpha", "Hard", 0.2),
        stock("B1.US", "Beta", "Banks", 0.5),
        stock("C1.US", "Gamma", "Mines", 0.4),
      ],
    });
    assert.deepEqual(result.symbols, ["A1.US", "B1.US", "C1.US", "A2.US"]);
  });

  it("skips a sector that is already 15% of equity", () => {
    const result = stratifiedTriage({
      equityUsd: 100,
      holdings: [{ sector: "Alpha", marketValueUsd: 15 }],
      rows: [stock("A1.US", "Alpha", "Soft", 0.9), stock("B1.US", "Beta", "Banks", 0.4)],
    });
    assert.deepEqual(result.symbols, ["B1.US"]);
  });

  it("surfaces a 6-month winner that plunged last week on the post-plunge axis", () => {
    const plunged = stock("LEAD.US", "Tech", "Chips", 0.05);
    plunged.raw.PriceChange6M = 0.25;
    plunged.raw.PriceChange1W = -0.12;
    plunged.raw.Shock1WAtr = -4.1;
    plunged.raw.PlungeDislocationScore = 0.95;
    const quiet = stock("QUIET.US", "Tech", "Chips", 0.04);
    quiet.raw.PriceChange6M = 0.25;
    quiet.raw.PriceChange1W = -0.02;
    quiet.raw.PlungeDislocationScore = 0.99;
    const result = stratifiedTriage({
      rows: [plunged, quiet, stock("SLOW.US", "Banks", "Money", 0.4)],
    });
    assert.ok(result.symbols.includes("LEAD.US"));
    assert.ok(result.symbols.indexOf("LEAD.US") < result.symbols.indexOf("QUIET.US"));
  });

  it("queues a buyback fund and drops any other label", () => {
    const result = stratifiedTriage({
      rows: [
        { type: "etf", symbol: "PKW.US", label: "buyback" },
        { type: "etf", symbol: "SPY.US", label: "growth" },
      ],
    });
    assert.deepEqual(result.etfSymbols, ["PKW.US"]);
  });
});

describe("stratifiedIndexQueue", () => {
  function stock(symbol, sector, archetype, rankScore, extra = {}) {
    return {
      symbol,
      assetType: "STOCK",
      exchange: "US",
      sector,
      archetype,
      rankScore,
      buyBarEligible: true,
      failedChecks: [],
      pendingChecks: [],
      ...extra,
    };
  }

  it("interleaves three sectors in archetype order and keeps a second depth", () => {
    const docs = [];
    for (const sector of ["Energy", "Health", "Tech"]) {
      const letter = sector[0];
      docs.push(stock(`${letter}C.US`, sector, "CONTAGION_PLUNGE", 0.9));
      docs.push(stock(`${letter}P.US`, sector, "POST_BEAT_PULLBACK", 0.5));
      docs.push(stock(`${letter}D.US`, sector, "DEEP_VALUE_COMPOUNDER", 0.2));
    }
    docs.push(stock("EC2.US", "Energy", "CONTAGION_PLUNGE", 0.1));
    const result = stratifiedIndexQueue({ docs, exchange: "US" });
    assert.deepEqual(result.symbols.slice(0, 9), [
      "EC.US",
      "EP.US",
      "ED.US",
      "HC.US",
      "HP.US",
      "HD.US",
      "TC.US",
      "TP.US",
      "TD.US",
    ]);
    assert.equal(result.symbols[9], "EC2.US");
  });

  it("drops a capped sector and admits only one percentile gap", () => {
    const holdings = [
      { sector: "Health", marketValueUsd: 10 },
      { sector: "Health", marketValueUsd: 10 },
      { sector: "Health", marketValueUsd: 10 },
    ];
    const docs = [
      stock("EC.US", "Energy", "CONTAGION_PLUNGE", 0.4),
      stock("HC.US", "Health", "CONTAGION_PLUNGE", 0.99),
      stock("GAP.US", "Energy", "DEEP_VALUE_COMPOUNDER", 0.2, {
        buyBarEligible: false,
        pendingChecks: ["sector:CashROECurrent"],
      }),
      stock("TWO.US", "Energy", "DEEP_VALUE_COMPOUNDER", 0.3, {
        buyBarEligible: false,
        pendingChecks: ["sector:CashROECurrent", "industry:CashROECurrent"],
      }),
      stock("MISS.US", "Energy", "CONTAGION_PLUNGE", 0.8, {
        buyBarEligible: false,
        failedChecks: ["EarningsMissTrap"],
      }),
    ];
    const result = stratifiedIndexQueue({ docs, exchange: "US", holdings });
    assert.deepEqual(result.symbols, ["EC.US", "GAP.US"]);
  });

  it("returns the five highest buyback scores", () => {
    const docs = [0.1, 0.5, 0.9, 0.6, 0.8, 0.7].map((rankScore, index) => ({
      symbol: `F${index}.US`,
      assetType: "ETF",
      exchange: "US",
      archetype: "BUYBACK_ETF_DISLOCATION",
      buyBarEligible: true,
      rankScore,
    }));
    docs.push({
      symbol: "NO.US",
      assetType: "ETF",
      exchange: "US",
      archetype: "BUYBACK_ETF_DISLOCATION",
      buyBarEligible: false,
      rankScore: 0.99,
    });
    const result = stratifiedIndexQueue({ docs, exchange: "US" });
    assert.deepEqual(result.etfSymbols, ["F2.US", "F4.US", "F5.US", "F3.US", "F1.US"]);
  });
});

describe("buyBarPreGate", () => {
  it("keeps a London international-board ticker off the research list", () => {
    const gate = buyBarPreGate({
      symbol: "0GTR.LSE",
      dcfQuality: "HIGH",
      raw: {
        ValuationDCF_Upside: 0.8,
        CashROECurrent: 0.2,
        CfoToNetIncomeCurrent: 1.2,
        FCFConversionCurrent: 1.1,
      },
    });
    assert.equal(gate.admit, false);
    assert.equal(gate.reason, "LONDON_IOB_UNLISTED");
    assert.notEqual(buyBarPreGate({ symbol: "VOD.LSE" }).reason, "LONDON_IOB_UNLISTED");
  });

  it("rejects a non-positive cash return before a deep dive", () => {
    const gate = buyBarPreGate({
      symbol: "AAA.US",
      dcfQuality: "HIGH",
      raw: {
        ValuationDCF_Upside: 0.8,
        CashROECurrent: 0,
        CfoToNetIncomeCurrent: 1,
        FCFConversionCurrent: 1,
      },
    });
    assert.equal(gate.status, "REJECTED");
    assert.equal(gate.reason, "CASH_QUALITY_LOW");
    assert.equal(gate.admit, false);
  });

  it("rejects stored DCF upside below 50%", () => {
    const gate = buyBarPreGate({
      symbol: "BBB.US",
      dcfQuality: "HIGH",
      raw: {
        ValuationDCF_Upside: 0.49,
        CashROECurrent: 0.1,
        CfoToNetIncomeCurrent: 1,
        FCFConversionCurrent: 1,
      },
    });
    assert.equal(gate.reason, "DCF_UPSIDE_BELOW_50PCT");
  });

  it("withholds N/A cash quality without rejecting the name", () => {
    const gate = buyBarPreGate({
      symbol: "CCC.US",
      dcfQuality: "HIGH",
      cashQuality: { quality: "N/A", reasonCode: "MISSING_DATA", cashRoe: null },
      raw: { ValuationDCF_Upside: 0.8 },
    });
    assert.equal(gate.admit, false);
    assert.equal(gate.status, null);
    assert.equal(gate.reason, null);
  });
});
