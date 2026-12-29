import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateLiveShock } from "../../src/market/liveShock.js";

function assertClose(actual, expected, digits = 6) {
  assert.ok(
    Math.abs(actual - expected) < 10 ** -digits / 2,
    `expected ${actual} to be close to ${expected}`
  );
}

function plungeInputs(extra = {}) {
  const fairValue = 138;
  const storedUpside = 0.38;
  const prevClose = fairValue / (1 + storedUpside);
  const livePrice = fairValue / 1.55;
  const dailyReturn = (livePrice - prevClose) / prevClose;
  const atr14 = (dailyReturn * prevClose) / -3;
  return {
    fairValue,
    storedUpside,
    livePrice,
    atr14,
    quality: "HIGH",
    cashRoe: 0.12,
    cfoToNetIncome: 1.1,
    fcfConversion: 0.8,
    ...extra,
  };
}

describe("evaluateLiveShock", () => {
  it("promotes a 38% stored upside that falls 3 ATR to a 55% live upside", () => {
    const result = evaluateLiveShock(plungeInputs());
    assertClose(result.dailyAtrShock, -3);
    assertClose(result.liveDcfUpside, 0.55);
    assert.equal(result.promote, true);
    assert.equal(result.priorityOverride, 1);
  });

  it("does not promote the same plunge when a cash ratio is missing", () => {
    const result = evaluateLiveShock(plungeInputs({ cashRoe: null }));
    assert.equal(result.promote, false);
    assert.equal(result.priorityOverride, null);
  });

  it("returns null when ATR is missing", () => {
    assert.equal(evaluateLiveShock(plungeInputs({ atr14: null })), null);
  });
});
