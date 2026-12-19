import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { matchesBondLikeEtf } from "../../src/labels/etfBondLike.js";
import { matchesPreferredSecuritiesEtf } from "../../src/labels/etfPreferredLike.js";
import { computeEtfLabels } from "../../src/labels/etfLabelEngine.js";

describe("etfBondLike", () => {
  it("does not classify preferred securities ETFs as bond-like", () => {
    const ctx = {
      etfCategory: "Preferred Stock",
      name: "SPDR ICE Preferred Securities ETF",
      etfBondNetAssets: 0,
    };
    assert.equal(matchesPreferredSecuritiesEtf(ctx), true);
    assert.equal(matchesBondLikeEtf(ctx), false);
  });

  it("still classifies treasury and target-maturity bond ETFs as bond-like", () => {
    assert.equal(
      matchesBondLikeEtf({
        etfCategory: "Intermediate Government",
        name: "iShares Treasury ETF",
      }),
      true,
    );
    assert.equal(
      matchesBondLikeEtf({
        etfCategory: "Target Maturity",
        name: "iShares iBonds Dec 2026 Term Treasury ETF",
        etfBondNetAssets: 40,
      }),
      true,
    );
  });

  it("does not tag broad fixed income in the name without bond signals", () => {
    const labels = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Category: "Large Blend",
            Name: "Global Fixed Income Strategy ETF",
          },
          ETF_Data: {
            Asset_Allocation: { Bond: { "Net_Assets_%": "5" } },
          },
        },
      },
      { symbol: "GFIX.US", name: "Global Fixed Income Strategy ETF" },
    );
    assert.equal(labels.includes("bonds"), false);
  });

  it("tags PSK-like preferred ETFs with preferred-securities, not bonds", () => {
    const labels = computeEtfLabels(
      {
        fundamentals: {
          General: {
            Category: "Preferred Stock",
            Name: "SPDR ICE Preferred Securities ETF",
          },
          ETF_Data: {
            Asset_Allocation: { Bond: { "Net_Assets_%": "0" } },
          },
        },
      },
      { symbol: "PSK.US", name: "SPDR ICE Preferred Securities ETF" },
    );
    assert.ok(labels.includes("preferred-securities"));
    assert.equal(labels.includes("bonds"), false);
  });
});
