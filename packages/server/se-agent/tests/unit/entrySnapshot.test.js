import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { thesisPayloadFromInput } from "../../src/journal/agentTraderJournal.js";
import { buildEntrySnapshot } from "../../src/decisions/strategy/entrySnapshot.js";

describe("buildEntrySnapshot", () => {
  it("keeps missing readings null and scales ATR with the quote price", () => {
    const snap = buildEntrySnapshot({
      now: new Date("2026-12-15T15:00:00.000Z"),
      row: { symbol: "VOD.LSE", sector: "Communication Services", signs: { CashROECurrent: 0.2 } },
      company: {
        metrics: { FCFYieldCurrent: 0.04, valuationDCF: { currentPrice: 100 } },
        technicals: { atr14: 2 },
      },
    });
    assert.equal(snap.readings.FCFYieldCurrent, 0.04);
    assert.equal(snap.readings.CashROECurrent, 0.2);
    assert.equal(snap.readings.GrossProfitToAssetsCurrent, null);
    assert.equal(snap.readings.terminalValueShare, null);
    assert.equal(snap.readings.atrPct, 2);
    assert.equal(snap.percentiles.sector.CashROECurrent, null);
  });

  it("keeps a GBX ATR and price in the same unit", () => {
    const snap = buildEntrySnapshot({
      company: {
        listing: { currency: "GBX" },
        metrics: { valuationDCF: { currentPrice: 100, metadata: { priceCurrency: "GBX" } } },
        technicals: { atr14: 200 },
      },
    });
    assert.equal(snap.readings.atrPct, 200);
  });
});

describe("thesis payload trail fields", () => {
  it("keeps the entry snapshot when a later update only moves the stop", () => {
    const stored = {
      entryPrice: 10,
      entryFairValue: 18,
      entrySnapshot: { at: "2026-12-01T00:00:00.000Z", readings: { FCFYieldCurrent: 0.05 } },
      highWaterPrice: 12,
      trailingActive: true,
      trailingStop: 11,
    };
    const next = thesisPayloadFromInput({ plannedStopLoss: 11.5 }, stored);
    assert.equal(next.entryFairValue, 18);
    assert.equal(next.entrySnapshot.readings.FCFYieldCurrent, 0.05);
    assert.equal(next.highWaterPrice, 12);
    assert.equal(next.trailingActive, true);
    assert.equal(next.trailingStop, 11);
    assert.equal(next.plannedStopLoss, 11.5);
  });
});
