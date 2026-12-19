import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapIbkrTradeToFill } from "../../src/mapIbkrTradeFill.js";

const AUD = 0.6660054;

describe("mapIbkrTradeToFill", () => {
  it("converts an ASX execution into a dollar fill the close math can read", () => {
    const fxToUsdByCurrency = new Map([["AUD", AUD]]);
    const sell = mapIbkrTradeToFill(
      {
        symbol: "BPT",
        side: "S",
        size: 500,
        price: "0.835",
        listing_exchange: "ASX",
        exchange: "ASX",
        conid: 14062281,
      },
      { fxToUsdByCurrency }
    );
    const buy = mapIbkrTradeToFill(
      {
        symbol: "BPT",
        side: "B",
        size: 500,
        price: "0.880",
        listing_exchange: "ASX",
        conid: 14062281,
      },
      { fxToUsdByCurrency }
    );
    assert.equal(sell.buydySymbol, "BPT.AU");
    assert.equal(sell.side, "SELL");
    assert.equal(sell.status, "filled");
    assert.equal(sell.quantity, 500);
    assert.ok(Math.abs(sell.limitPrice - 0.835 * AUD) < 1e-9);
    assert.equal(buy.side, "BUY");
    const realized = 500 * sell.limitPrice - 500 * buy.limitPrice;
    assert.ok(Math.abs(realized - 500 * (0.835 - 0.88) * AUD) < 1e-6);
  });

  it("does not treat an ASX price as dollars when the AUD rate is missing", () => {
    const fill = mapIbkrTradeToFill(
      {
        symbol: "BPT",
        side: "S",
        size: 500,
        price: "0.835",
        listing_exchange: "ASX",
      },
      { fxToUsdByCurrency: new Map() }
    );
    assert.equal(fill, null);
  });

  it("keeps a US trade in dollars", () => {
    const fill = mapIbkrTradeToFill({
      symbol: "AAPL",
      side: "BUY",
      size: 2,
      price: 190.5,
      listing_exchange: "NASDAQ",
    });
    assert.equal(fill.buydySymbol, "AAPL.US");
    assert.equal(fill.limitPrice, 190.5);
    assert.equal(fill.side, "BUY");
  });
});
