import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveBybitSpotSymbol } from "../../src/symbolMap.js";

describe("@buydy/se-bybit symbolMap", () => {
  it("resolves BTC.BYBIT to listed spot symbol", () => {
    const known = new Set(["BTCUSDT", "ETHUSDT"]);
    assert.equal(resolveBybitSpotSymbol("BTC.BYBIT", known), "BTCUSDT");
  });
});
