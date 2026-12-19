import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { majorCurrencyForQuote, quoteMinorUnitScale } from "../../src/metricsUtils.js";

describe("quoteMinorUnitScale", () => {
  it("scales ZAC, GBX, GBp, and ILA to 0.01 and leaves GBP at 1", () => {
    assert.equal(quoteMinorUnitScale("ZAC"), 0.01);
    assert.equal(quoteMinorUnitScale("GBX"), 0.01);
    assert.equal(quoteMinorUnitScale("GBp"), 0.01);
    assert.equal(quoteMinorUnitScale("ILA"), 0.01);
    assert.equal(quoteMinorUnitScale("ILS"), 1);
    assert.equal(quoteMinorUnitScale("GBP"), 1);
    assert.equal(quoteMinorUnitScale("USD"), 1);
  });

  it("names the major unit after the scale", () => {
    assert.equal(majorCurrencyForQuote("ZAC"), "ZAR");
    assert.equal(majorCurrencyForQuote("GBX"), "GBP");
    assert.equal(majorCurrencyForQuote("GBp"), "GBP");
    assert.equal(majorCurrencyForQuote("ILA"), "ILS");
    assert.equal(majorCurrencyForQuote("GBP"), "GBP");
  });
});
