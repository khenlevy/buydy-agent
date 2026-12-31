import assert from "node:assert/strict";
import test from "node:test";
import { fullSectorSymbols, nextFreshSymbol } from "../../src/research/controller/screenCursor.js";
import { nextFreshWalkFallback } from "../../src/agentLoop/runIteration.js";

const NOW = new Date("2026-12-31T05:20:00Z"); // Shanghai trades.
const held = (sector, n) =>
  Array.from({ length: n }, (_, i) => ({ symbol: `H${i}.US`, sector, marketValueUsd: 100 }));
const triageRows = [
  { symbol: "600104.SHG", sector: "Industrials" },
  { symbol: "600028.SHG", sector: "Energy" },
  { symbol: "600030.SHG", sector: null },
];

test("a sector at three holdings is full; an unknown sector or book filters nothing", () => {
  const book = {
    sectorHoldings: [...held("Industrials", 3), ...held("Energy", 2)],
    equityUsd: 8000,
  };
  assert.deepEqual([...fullSectorSymbols(triageRows, book)], ["600104.SHG"]);
  assert.equal(fullSectorSymbols(triageRows, {}).size, 0);
});

test("a full sector is skipped on the walk and among unfinished seats", async () => {
  // Rows without readings do not pass the triage gate, so the walk reads the plain list here.
  const store = {
    latestFreshScreen: async () => ({
      readySymbols: ["600104.SHG", "600028.SHG"],
      unreadableSymbols: [],
      triageRows: [],
    }),
    cooldownMap: async () => new Map(),
  };
  const book = { sectorHoldings: held("Industrials", 3), equityUsd: 8000 };
  assert.equal(await nextFreshSymbol(store, { now: NOW }), "600104.SHG");
  const withRows = {
    ...store,
    latestFreshScreen: async () => ({ readySymbols: [], unreadableSymbols: [], triageRows }),
  };
  const provisional = ["600104.SHG", "600028.SHG"];
  assert.equal(await nextFreshSymbol(withRows, { provisional, now: NOW }), "600104.SHG");
  assert.equal(await nextFreshSymbol(withRows, { provisional, book, now: NOW }), "600028.SHG");
});

test("a lead that only the market walk lists is skipped when its sector is full", async () => {
  // 2026-12-31: MTDR.US and APA.US came from the walk; the saved screen had no row for them.
  const run = {
    market: {
      screenCache: {
        rows: [
          { symbol: "600028.SHG", sector: "Energy" },
          { symbol: "600030.SHG", sector: "Financial Services" },
        ],
      },
    },
    pass: { untilStop: true, sectorHoldings: held("Energy", 3), equityUsd: 8000 },
    researchStore: {
      latestFreshScreen: async () => ({ triageRows: [] }),
      cooldownMap: async () => new Map(),
    },
  };
  assert.equal(await nextFreshWalkFallback(run, new Set(), NOW), "600030.SHG");
  run.pass.sectorHoldings = [];
  assert.equal(await nextFreshWalkFallback(run, new Set(), NOW), "600028.SHG");
});
