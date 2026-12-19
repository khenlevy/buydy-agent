import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  matchesRareEarthEtf,
  matchesRareMetalsEtf,
} from "../../src/labels/etfRareMineralsLabel.js";

describe("etfRareMineralsLabel", () => {
  it("tags known rare-earth ETF names from production", () => {
    for (const ctx of [
      { name: "VanEck Rare Earth/Strategic Metals ETF", etfIndexName: "MVIS Global Rare Earth/Strategic Metals Index" },
      { name: "Global X Rare Earth & Critical Materials ETF", etfIndexName: "Solactive Rare Earth & Critical Materials Index" },
      { name: "Sprott Rare Earths Ex-China ETF" },
      { name: "Optica Rare Earths & Critical Materials ETF" },
    ]) {
      assert.equal(matchesRareEarthEtf(ctx), true, ctx.name);
    }
  });

  it("tags rare-metals and critical-materials phrasing", () => {
    for (const ctx of [
      { name: "VanEck Rare Earth/Strategic Metals ETF" },
      { name: "Global X Rare Earth & Critical Materials ETF" },
      { name: "Optica Rare Earths & Critical Materials ETF" },
      { etfDescription: "Invests in companies producing critical minerals for energy transition." },
      { etfIndexName: "Strategic Metals Producers Index" },
    ]) {
      assert.equal(matchesRareMetalsEtf(ctx), true, JSON.stringify(ctx));
    }
  });

  it("tags REXC as rare-earth only, not rare-metals", () => {
    const rexc = { name: "Sprott Rare Earths Ex-China ETF" };
    assert.equal(matchesRareEarthEtf(rexc), true);
    assert.equal(matchesRareMetalsEtf(rexc), false);
  });

  it("does not tag generic metals and mining ETFs", () => {
    for (const ctx of [
      { name: "iShares MSCI Global Metals & Mining ETF", etfIndexName: "MSCI ACWI Metals & Mining Index" },
      { name: "Global X Copper Miners ETF", etfIndexName: "Solactive Global Copper Miners Index" },
      { name: "SPDR S&P Metals & Mining ETF" },
    ]) {
      assert.equal(matchesRareEarthEtf(ctx), false, ctx.name);
      assert.equal(matchesRareMetalsEtf(ctx), false, ctx.name);
    }
  });
});
