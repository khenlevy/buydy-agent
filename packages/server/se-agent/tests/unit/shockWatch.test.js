import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { listingFairValue } from "../../src/market/shockWatch.js";

describe("price-shock watchlist read", () => {
  it("never compares a USD fair value with a native price", () => {
    assert.equal(listingFairValue({ fairValue: 10, metadata: { priceCurrency: "NOK" } }), null);
    assert.equal(listingFairValue({ fairValuePerShare: 12 }), 12);
    assert.equal(listingFairValue({ fairValue: -1 }), null);
  });
});
