import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateEntryDecision,
  mergeEntryIntoRisk,
} from "../../src/decisions/evaluateEntryDecision.js";

const NOW = new Date("2026-10-20T15:00:00.000Z");

function deepDiveCompany(symbol, sector) {
  return {
    symbol,
    company: { symbol, sector, industry: `${sector} Tools`, name: symbol, isin: "US0000000001" },
    listing: { country: "USA", cap: 50_000_000_000 },
    models: { dcf: { quality: "HIGH", upsidePct: 0.8 } },
    metrics: {
      AverageDailyDollarVolume20Usd: 500_000_000,
      CashROECurrent: 0.2,
      CfoToNetIncomeCurrent: 1.1,
      FCFConversionCurrent: 0.8,
    },
  };
}

function harness(overrides = {}) {
  const calls = [];
  const provider = {
    getCompanyDeepDive: async (args) => {
      calls.push(["deepDive", args.symbols]);
      return {
        companies: [deepDiveCompany("AAA.US", "Tech"), deepDiveCompany("HLD.US", "Energy")],
      };
    },
    searchStocksAndUniverse: async (args) => {
      calls.push(["search", args.query]);
      return { suggestions: [{ symbol: "aaa.us" }, { Code: "AAA" }] };
    },
    getCompanyDisclosures: async (args) => {
      calls.push(["disclosures", args.symbol, args.limit]);
      return { items: [] };
    },
    ...overrides.provider,
  };
  const broker = {
    getAccountSummary: async () => ({ cash: 50_000, netLiquidationUsd: 100_000 }),
    getPositions: async () => [{ buydySymbol: "HLD.US", marketValue: 5_000, unrealizedPnl: 10 }],
    listOpenOrders: async () => [],
  };
  return { calls, provider, broker };
}

const memory = { thesis: null, policy: { liveRules: [] }, avoidSymbols: [] };
const order = { buydySymbol: "aaa.us", side: "buy", quantity: 10, limitPrice: 100 };

describe("evaluateEntryDecision flow", () => {
  it("passes a clean buy and reads deep dive, ISIN listings, then filings", async () => {
    const { calls, provider, broker } = harness();
    const result = await evaluateEntryDecision({ order, provider, broker, now: NOW, ...memory });
    assert.deepEqual(calls, [
      ["deepDive", ["AAA.US", "HLD.US"]],
      ["search", "US0000000001"],
      ["disclosures", "AAA.US", 10],
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.buyGate, true);
    assert.deepEqual(result.reasons, []);
    assert.equal(result.candidateSymbol, "AAA.US");
    assert.equal(result.notionalUsd, 1000);
    assert.deepEqual(Object.keys(result.checks), [
      "book",
      "filing",
      "liquidity",
      "concentration",
      "thesis",
    ]);
    assert.equal(result.inputs.isin, "US0000000001");
  });

  it("does not count a sold stock the broker still lists at quantity 0", async () => {
    const rows = ["H1.US", "H2.US", "H3.US"];
    const reasonsWith = async (quantities) => {
      const { provider, broker } = harness({
        provider: {
          getCompanyDeepDive: async () => ({
            companies: ["AAA.US", ...rows].map((symbol) => deepDiveCompany(symbol, "Tech")),
          }),
        },
      });
      broker.getPositions = async () =>
        rows.map((buydySymbol, i) => ({ buydySymbol, quantity: quantities[i], marketValue: 100 }));
      const input = { order, provider, broker, now: NOW, ...memory };
      return (await evaluateEntryDecision(input)).reasons;
    };
    assert.ok((await reasonsWith([5, 5, 5])).includes("sector_concentration"));
    assert.ok(!(await reasonsWith([5, 5, 0])).includes("sector_concentration"));
    assert.ok((await reasonsWith([5, 5, undefined])).includes("sector_concentration"));
  });

  it("fails closed when the deep dive throws and keeps going when the side loaders throw", async () => {
    const boom = async () => {
      throw new Error("down");
    };
    const { provider, broker } = harness({
      provider: {
        getCompanyDeepDive: boom,
        searchStocksAndUniverse: boom,
        getCompanyDisclosures: boom,
      },
    });
    const result = await evaluateEntryDecision({ order, provider, broker, now: NOW, ...memory });
    assert.equal(result.ok, false);
    assert.ok(result.reasons.includes("buy_bar"));
    assert.ok(result.reasons.includes("isin_unresolved"));
    assert.equal(result.inputs.isin, null);
  });

  it("keeps early-exit shapes for a missing symbol and a missing provider", async () => {
    assert.deepEqual(await evaluateEntryDecision({ order: { side: "BUY" } }), {
      ok: false,
      reasons: ["symbol_required"],
      checks: {},
      skipped: false,
    });
    assert.deepEqual(
      await evaluateEntryDecision({
        order: { side: "BUY", symbol: "X.US" },
        limits: { requireEntryDecision: false },
      }),
      { ok: true, reasons: [], checks: {}, skipped: true }
    );
  });

  it("appends entry reasons onto a risk result only when the entry blocks", () => {
    const risk = { allowed: true, reasons: ["a"] };
    assert.deepEqual(mergeEntryIntoRisk(risk, null), { ...risk, entryDecision: null });
    const blocked = { ok: false, skipped: false, reasons: ["b"] };
    assert.deepEqual(mergeEntryIntoRisk(risk, blocked), {
      allowed: false,
      reasons: ["a", "b"],
      entryDecision: blocked,
    });
  });
});
