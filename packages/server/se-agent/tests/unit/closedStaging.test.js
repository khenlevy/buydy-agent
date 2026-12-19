import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stagedClosedIndexSymbols } from "../../src/research/researchCase.js";

function listed(symbol, rankScore, etf = false) {
  return {
    symbol,
    buyBarEligible: true,
    rankScore,
    assetType: etf ? "ETF" : "stock",
    archetype: etf ? "BUYBACK_ETF_DISLOCATION" : "DEEP_VALUE_COMPOUNDER",
  };
}

describe("stagedClosedIndexSymbols", () => {
  it("includes a later opening rank and does not take a third stock from the first wave", () => {
    const symbols = stagedClosedIndexSymbols(
      [
        listed("A1.AU", 90),
        listed("A2.AU", 80),
        listed("A3.AU", 70),
        listed("AF.AU", 60, true),
        listed("U1.US", 10),
      ],
      new Date("2026-11-22T08:00:00.000Z")
    );
    assert.ok(symbols.includes("U1.US"));
    assert.equal(symbols.filter((symbol) => symbol.endsWith(".AU") && !symbol.startsWith("AF")).length, 2);
    assert.equal(symbols.includes("A3.AU"), false);
  });
});
