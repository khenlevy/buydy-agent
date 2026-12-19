import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBuybackEtf } from "../../src/labels/etfLabelCatalog.js";

describe("isBuybackEtf", () => {
  it("accepts only the buyback label", () => {
    assert.equal(isBuybackEtf("buyback"), true);
    assert.equal(isBuybackEtf("Buyback"), true);
    assert.equal(isBuybackEtf("growth"), false);
    assert.equal(isBuybackEtf(""), false);
  });
});