import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readBench, writeBench } from "../../src/benchFile.js";
import {
  claimUnsprintedExchanges,
  createBenchSprint,
  createPreopenFocus,
} from "../../src/cycle/benchSprint.js";
import { readPicks, writePicks } from "../../src/picksFile.js";

const IDS = [
  "ValuationDCF_Upside",
  "ValuationLynch_Upside",
  "EvToEbitdaCurrent",
  "NetDebtToEBITDACurrent",
  "DebtToEquityCurrent",
  "PriceToEarningsCurrent",
];
const LOWER_IS_BETTER = new Set([
  "EvToEbitdaCurrent",
  "NetDebtToEBITDACurrent",
  "DebtToEquityCurrent",
  "PriceToEarningsCurrent",
]);

/** A seat whose favorable peer rank is `quality` on every duel metric. */
function ranked(symbol, quality) {
  const signs = {
    ValuationDCF_Upside: 0.6,
    CashROECurrent: 0.2,
    CfoToNetIncomeCurrent: 1,
    FCFConversionCurrent: 0.8,
  };
  for (const id of IDS) signs[`industry:${id}`] = LOWER_IS_BETTER.has(id) ? 1 - quality : quality;
  return {
    symbol,
    type: "stock",
    dcfQuality: "HIGH",
    sector: "Technology",
    industry: "Software",
    signs,
    cashQuality: {
      quality: "HIGH",
      cashRoe: 0.2,
      cfoToNetIncome: 1,
      fcfConversion: 0.8,
    },
    updatedAt: "2026-11-18T00:00:00.000Z",
    score: 0,
    reason: "Seated.",
    compared: [],
  };
}

function cycleState() {
  return {
    heldSymbolList: [],
    workingSymbolList: [],
    savedPicks: { opportunities: [] },
    boardSymbols: [],
    marketDb: null,
    seatLiquidity: {},
    strategySettings: {
      stockSeats: 8,
      etfSeats: 8,
      minSharedRounds: 5,
      benchMarginRounds: 2,
      benchDays: 30,
    },
  };
}

describe("market-open bench sprint", () => {
  let dir;
  let priorDir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-bench-"));
    priorDir = process.env.AGENT_AUDIT_LOG_DIR;
    process.env.AGENT_AUDIT_LOG_DIR = dir;
  });
  afterEach(() => {
    if (priorDir === undefined) delete process.env.AGENT_AUDIT_LOG_DIR;
    else process.env.AGENT_AUDIT_LOG_DIR = priorDir;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("re-challenges a bench name on the opening exchange; a winner is seated, the loser benched", async () => {
    const board = ["A1.US", "A2.US", "A3.US", "A4.US", "A5.US", "A6.US", "A7.US", "A8.US"].map(
      (symbol) => ranked(symbol, 0.5)
    );
    writePicks(board);
    const benchedAt = new Date(Date.now() - 60_000).toISOString();
    writeBench([
      {
        symbol: "WIN.US",
        type: "stock",
        reason: "Lost.",
        gap: -1,
        benchedAt,
        row: { ...ranked("WIN.US", 0.95), researchStatus: "QUALIFIED" },
      },
      {
        symbol: "SIE.XETRA",
        type: "stock",
        reason: "Lost.",
        gap: 0,
        benchedAt,
        row: { ...ranked("SIE.XETRA", 0.95), researchStatus: "QUALIFIED" },
      },
    ]);
    const state = cycleState();
    const sprint = createBenchSprint(state);
    const opensAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const result = await sprint([{ exchange: "US", opensAt }]);
    assert.deepEqual(result.challenged, ["WIN.US"]);
    assert.deepEqual(result.seated, ["WIN.US"]);
    const seated = readPicks().opportunities.map((row) => row.symbol);
    assert.ok(seated.includes("WIN.US"));
    assert.equal(seated.length, 8);
    const bench = readBench().map((entry) => entry.symbol);
    assert.ok(bench.includes("SIE.XETRA"), "a name on another exchange waits for its own open");
    assert.equal(bench.includes("WIN.US"), false);
    assert.equal(bench.length, 2, "the displaced seat joins the bench");
    assert.deepEqual(state.boardSymbols.sort(), seated.sort());

    const again = await sprint([{ exchange: "US", opensAt }]);
    assert.deepEqual(again, { challenged: [], seated: [], refreshed: [] });
  });

  it("claims each prepared open once, and only inside the lead window", () => {
    const opensAt = "2030-01-02T14:30:00.000Z";
    const lead = 15 * 60_000;
    const early = new Date("2030-01-02T13:45:00.000Z");
    const inside = new Date("2030-01-02T14:20:00.000Z");
    assert.deepEqual(claimUnsprintedExchanges([{ exchange: "TO", opensAt }], early, lead), []);
    assert.deepEqual(claimUnsprintedExchanges([{ exchange: "TO", opensAt }], inside, lead), ["TO"]);
    assert.deepEqual(claimUnsprintedExchanges([{ exchange: "TO", opensAt }], inside, lead), []);
  });

  it("orders the research pause: provisional seats, bench names, then new heatmap names", async () => {
    writePicks([
      ranked("CONF.US", 0.6),
      { ...ranked("PROV.US", 0.6), researchStatus: "OPEN" },
      { ...ranked("PROV.XETRA", 0.6), researchStatus: "OPEN" },
    ]);
    const benchedAt = new Date(Date.now() - 60_000).toISOString();
    writeBench([
      {
        symbol: "BEN.US",
        type: "stock",
        reason: "Lost.",
        gap: 0,
        benchedAt,
        row: ranked("BEN.US", 0.6),
      },
      {
        symbol: "COOL.US",
        type: "stock",
        reason: "Lost.",
        gap: -1,
        benchedAt,
        row: ranked("COOL.US", 0.6),
      },
    ]);
    const state = cycleState();
    state.heldSymbolList = ["HELD.US"];
    const store = {
      cooldownMap: async () =>
        new Map([["COOL.US", new Date(Date.now() + 3_600_000).toISOString()]]),
    };
    const focus = createPreopenFocus(state, { researchStore: store });
    const soon = new Date(Date.now() + 5 * 60_000).toISOString();
    const later = new Date(Date.now() + 50 * 60_000).toISOString();
    const [us, de] = await focus([
      { exchange: "US", opensAt: soon, symbols: ["HEAT.US", "HELD.US", "PROV.US"] },
      { exchange: "XETRA", opensAt: later, symbols: ["SAP.XETRA"] },
    ]);
    assert.deepEqual(us.symbols, ["PROV.US", "BEN.US", "HEAT.US"]);
    assert.deepEqual(us.focus, { provisional: ["PROV.US"], bench: ["BEN.US"] });
    assert.deepEqual(de.symbols, ["SAP.XETRA"], "an open outside the window keeps its list");
  });
});
