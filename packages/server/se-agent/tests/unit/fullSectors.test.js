import assert from "node:assert/strict";
import test from "node:test";
import { unbuyableReason, unbuyableSymbols } from "../../src/decisions/unbuyable.js";
import { nextFreshSymbol } from "../../src/research/controller/screenCursor.js";
import { evaluateConcentration } from "../../src/decisions/concentration.js";
import { evidenceFromScreen } from "../../src/research/case/evidence/screenEvidence.js";
import { symbolsBySector } from "../../src/tools/stockScreen/triageRows.js";
import { nextFreshWalkFallback } from "../../src/agentLoop/runIteration.js";

const NOW = new Date("2026-12-31T05:20:00Z"); // Shanghai trades.
const held = (sector, n) =>
  Array.from({ length: n }, (_, i) => ({
    symbol: `H${i}.US`,
    sector,
    marketValueUsd: 100,
  }));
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
  assert.deepEqual([...unbuyableSymbols(triageRows, book)], ["600104.SHG"]);
  assert.equal(unbuyableSymbols(triageRows, {}).size, 0);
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
    latestFreshScreen: async () => ({
      readySymbols: [],
      unreadableSymbols: [],
      triageRows,
    }),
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
    pass: {
      untilStop: true,
      sectorHoldings: held("Energy", 3),
      equityUsd: 8000,
    },
    researchStore: {
      latestFreshScreen: async () => ({ triageRows: [] }),
      cooldownMap: async () => new Map(),
    },
  };
  assert.equal(await nextFreshWalkFallback(run, new Set(), NOW), "600030.SHG");
  run.pass.sectorHoldings = [];
  assert.equal(await nextFreshWalkFallback(run, new Set(), NOW), "600028.SHG");
});

test("a saved screen keeps the sectors, so a full sector is skipped after it is read back", async () => {
  // 2026-12-31: the saved screen had no sectors, and 17 of 25 names researched could not be bought.
  const saved = evidenceFromScreen({
    companies: [],
    readySymbols: ["600104.SHG", "600028.SHG"],
    unreadableSymbols: [],
    symbolsBySector: symbolsBySector([
      ...triageRows,
      { symbol: "510300.SHG", sector: "Energy", type: "etf" },
    ]),
  });
  assert.deepEqual(saved.symbolsBySector, {
    Industrials: ["600104.SHG"],
    Energy: ["600028.SHG"],
  });
  const store = {
    latestFreshScreen: async () => JSON.parse(JSON.stringify(saved)),
    cooldownMap: async () => new Map(),
  };
  const book = { sectorHoldings: held("Industrials", 3), equityUsd: 8000 };
  assert.equal(await nextFreshSymbol(store, { now: NOW }), "600104.SHG");
  assert.equal(await nextFreshSymbol(store, { book, now: NOW }), "600028.SHG");
});

test("a name from this run's own screen is skipped when the saved one does not list it", async () => {
  const run = {
    stockScreens: [
      {
        symbols: ["600104.SHG", "600028.SHG"],
        symbolsBySector: { Industrials: ["600104.SHG"] },
      },
    ],
    pass: {
      untilStop: true,
      sectorHoldings: held("Industrials", 3),
      equityUsd: 8000,
    },
    researchStore: {
      latestFreshScreen: async () => ({}),
      cooldownMap: async () => new Map(),
    },
  };
  assert.equal(await nextFreshWalkFallback(run, new Set(), NOW), "600028.SHG");
});

test("a whole-market screen keeps every stock's sector", () => {
  // 2026-12-31: the live screen listed 6,574 stocks, over three times the triage row cap.
  const companies = Array.from({ length: 6574 }, (_, i) => ({
    symbol: `S${i}.US`,
    sector: "Energy",
  }));
  assert.equal(symbolsBySector(companies).Energy.length, 6574);
});

test("an unclassified listing is not researched, and the buy check refuses it", () => {
  // 2026-12-31: RHM.HA (Rheinmetall) was researched as "Other" with Industrials already full.
  const rows = [{ symbol: "RHM.HA", sector: "Other" }, ...triageRows];
  assert.deepEqual([...unbuyableSymbols(rows, {})], ["RHM.HA"]);
  const check = (candidateSector) =>
    evaluateConcentration({ accountEquityUsd: 8000, notionalUsd: 400, candidateSector });
  assert.ok(check("Other").reasons.includes("sector_unknown"));
  assert.deepEqual(check("Technology").reasons, []);
});
