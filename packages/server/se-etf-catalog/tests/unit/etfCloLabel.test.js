import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { matchesCloEtf } from "../../src/labels/etfCloLabel.js";

describe("etfCloLabel", () => {
  it("matches CLO word in ETF name and index", () => {
    assert.equal(
      matchesCloEtf({
        name: "Janus Henderson AAA CLO ETF",
        etfIndexName: "Bloomberg AAA CLO Index",
      }),
      true,
    );
  });

  it("matches collateralized loan obligation phrasing", () => {
    assert.equal(
      matchesCloEtf({
        etfDescription: "Invests in collateralized loan obligations.",
      }),
      true,
    );
  });

  it("does not match cloud computing ETFs", () => {
    assert.equal(
      matchesCloEtf({
        name: "Global X Cloud Computing ETF",
        etfIndexName: "Indxx Global Cloud Computing Index",
        etfDescription: "Cloud and SaaS companies",
      }),
      false,
    );
  });
});
