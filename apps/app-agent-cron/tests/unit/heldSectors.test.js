import assert from "node:assert/strict";
import test from "node:test";
import { createCycleState } from "../../src/cycle/cycleState.js";
import { loadHeldSectors } from "../../src/cycle/researchContext.js";

const positions = [
  { symbol: "BOL.ST", marketValue: 128 },
  { symbol: "TFI.PA", marketValue: 140 },
];

test("held names get their sector from the Buydy API, not the broker row", async () => {
  const state = createCycleState();
  state.initialHeldPositions = positions;
  state.market = {
    getCompanyDeepDive: async () => ({
      companies: [
        { symbol: "BOL.ST", company: { sector: "Basic Materials" } },
        { symbol: "TFI.PA", error: "timeout" },
      ],
    }),
  };
  await loadHeldSectors(state);
  assert.deepEqual(state.sectorHoldings, [
    { symbol: "BOL.ST", sector: "Basic Materials", marketValueUsd: 128 },
  ]);
});

test("a failed read leaves the list empty and does not stop the cycle", async () => {
  const state = createCycleState();
  state.initialHeldPositions = positions;
  state.market = {
    getCompanyDeepDive: async () => {
      throw new Error("api down");
    },
  };
  await loadHeldSectors(state);
  assert.deepEqual(state.sectorHoldings, []);
});
