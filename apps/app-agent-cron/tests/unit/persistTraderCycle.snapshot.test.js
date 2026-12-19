/**
 * Characterization snapshots for persistTraderCycle: every Mongo document it writes
 * (agent_trader_memory, agent_trader_journal) and every local file (picks, book,
 * decision problems) must keep the same shape and values.
 *
 * Refresh only on an intended shape change: UPDATE_PERSIST_SNAPSHOTS=1 yarn test
 */
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { persistTraderCycle } from "../../src/persistTraderCycle.js";
import { createDocumentDb } from "../replay/harness.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNAP_DIR = path.join(HERE, "__snapshots__", "persistTraderCycle");
const UPDATE = process.env.UPDATE_PERSIST_SNAPSHOTS === "1";
const NOW = Date.parse("2026-11-03T15:00:00.000Z");
const USER = "snapshot-owner";

function matchSnapshot(name, value) {
  const actual = `${JSON.stringify(value, null, 2)}\n`;
  const file = path.join(SNAP_DIR, name);
  if (UPDATE || !fs.existsSync(file)) {
    fs.mkdirSync(SNAP_DIR, { recursive: true });
    fs.writeFileSync(file, actual, "utf8");
    return;
  }
  assert.equal(actual, fs.readFileSync(file, "utf8"), `snapshot ${name} changed`);
}

function readJson(dir, name) {
  const file = path.join(dir, name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

function paperBroker({ kind = "paper-local", positions = [], orders = [], fills = [], account }) {
  return {
    kind,
    async getAccountSummary() {
      return account || { netLiquidationUsd: 100_000, cash: 60_000, buyingPower: 120_000 };
    },
    async getPositions() {
      return positions;
    },
    async listOpenOrders() {
      return orders;
    },
    async listFills() {
      return fills;
    },
  };
}

function seedMemory(db, memory) {
  db.collection("agent_trader_memory");
  db.documents("agent_trader_memory").push({ userId: USER, ...memory });
}

function seedJournal(db, rows) {
  db.collection("agent_trader_journal");
  const docs = db.documents("agent_trader_journal");
  for (const row of rows) {
    docs.push({
      _id: `seed-${docs.length + 1}`,
      userId: USER,
      createdAt: new Date(NOW - 3_600_000 + docs.length),
      ibkrOrderId: null,
      ...row,
    });
  }
}

async function runScenario(name, { db, ctx }) {
  const out = await persistTraderCycle({
    userId: USER,
    playbookId: "continuous-paper-loop",
    durationMs: 4321,
    getDb: async () => db,
    env: {},
    ...ctx,
  });
  return {
    name,
    returned: out,
    memory: db.documents("agent_trader_memory"),
    journal: db.documents("agent_trader_journal"),
  };
}

describe("persistTraderCycle snapshots", () => {
  let dir;
  const prevDir = process.env.AGENT_AUDIT_LOG_DIR;
  before(() => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
  });
  after(() => {
    mock.timers.reset();
    if (prevDir == null) delete process.env.AGENT_AUDIT_LOG_DIR;
    else process.env.AGENT_AUDIT_LOG_DIR = prevDir;
  });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "persist-snap-"));
    process.env.AGENT_AUDIT_LOG_DIR = dir;
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function files() {
    return {
      picks: readJson(dir, "picks.json"),
      book: readJson(dir, "book.json"),
      problems: readJson(dir, "decision-problems.json"),
    };
  }

  it("first pass: orders, intents, thesis, qualified close, live paper book", async () => {
    const db = createDocumentDb();
    const toolCalls = [
      {
        name: "screen_stocks_heatmap",
        ok: true,
        arguments: { viewId: "top-triage-6m" },
      },
      {
        name: "get_company_deep_dive",
        ok: true,
        arguments: { symbols: ["TEL.OL"] },
      },
      {
        name: "upsert_trader_thesis",
        ok: true,
        arguments: {
          buydySymbol: "NHY.OL",
          oneLiner: "Thesis broke on cash.",
          status: "invalidated",
          dcfQuality: "LOW",
          upsidePct: 0.1,
          type: "stock",
        },
      },
      {
        name: "upsert_trader_thesis",
        ok: true,
        arguments: { symbol: "TEL.OL", oneLiner: "Dropped by close filter", status: "active" },
      },
      {
        name: "assess_trade_decision",
        ok: true,
        arguments: {
          buydySymbol: "tel.ol",
          side: "BUY",
          quantity: 10,
          limitPrice: 12.5,
          dcfQuality: "HIGH",
          upsidePct: 0.62,
        },
        resultSummary: { ok: true, reasons: [], notionalUsd: 999 },
      },
      {
        name: "assess_trade_decision",
        ok: true,
        arguments: { symbol: "EQNR.OL", quantity: 0 },
        resultSummary: { ok: false, reasons: ["policy_avoid", 7], notionalUsd: 50 },
      },
      {
        name: "preview_limit_order",
        ok: true,
        arguments: {
          buydySymbol: "TEL.OL",
          side: "BUY",
          quantity: 10,
          limitPrice: 12.5,
          stopLossPrice: 11,
          thesis: "DCF HIGH",
        },
      },
      { name: "preview_limit_order", ok: false, arguments: { buydySymbol: "BAD.OL" } },
      {
        name: "place_limit_order",
        ok: true,
        arguments: { buydySymbol: "TEL.OL", side: "BUY", quantity: 10, limitPrice: 12.5 },
        resultSummary: { ibkrOrderId: "ib-77" },
      },
      {
        name: "place_limit_order",
        ok: true,
        arguments: { symbol: "DNB.OL", side: "BUY", quantity: 1, price: 200 },
        orderId: "ord-2",
      },
      {
        name: "record_order_intent",
        ok: true,
        arguments: {
          type: "skip",
          buydySymbol: "EQNR.OL",
          oneLiner: "x".repeat(200),
          lesson: "Avoid names in a filing window.",
          nextFocus: "Read the EQNR.OL filing next.",
        },
      },
    ];
    const result = {
      toolCalls,
      stopReason: "stop",
      answer: "  Placed TEL.OL.  ",
      usage: { inputTokens: 100, outputTokens: 20 },
      researchClose: {
        symbol: "TEL.OL",
        status: "QUALIFIED",
        nextSymbol: "DNB.OL",
        findings: { dcf: { value: 0.62 } },
        signs: { FCFYieldCurrent: 0.05 },
        oneLiner: "Cash compounding.",
      },
      catalogNeedConsumed: true,
    };
    const broker = paperBroker({
      positions: [
        { symbol: "DNB.OL", quantity: 3, avgPrice: 190, marketPrice: 195, unrealizedPnl: 15 },
        { symbol: "ZERO.OL", quantity: 0, avgPrice: 1 },
      ],
      orders: [
        {
          orderId: "o-1",
          buydySymbol: "tel.ol",
          side: "BUY",
          quantity: "10",
          limitPrice: 12.5,
          createdAt: "2026-11-03T14:00:00.000Z",
        },
        { symbol: "DNB.OL", side: "SELL", price: 210, status: "Submitted" },
      ],
      fills: [
        { buydySymbol: "DNB.OL", side: "BUY", quantity: 3, limitPrice: 190, status: "filled" },
        { buydySymbol: "DNB.OL", side: "buy", quantity: 1, limitPrice: 190, status: "filled" },
        { symbol: "TEL.OL", side: "BUY", quantity: 1, limitPrice: 12, status: "filled" },
      ],
    });
    const out = await runScenario("first", {
      db,
      ctx: {
        result,
        broker,
        allowOrderPlacement: true,
        savedPicks: [{ symbol: "SAVED.OL", score: 0.5, type: "stock" }],
        screenLeader: "TEL.OL",
        orderAttempts: [],
        preparedEntries: [],
      },
    });
    matchSnapshot("first.json", { ...out, files: files() });
  });

  it("verified close, policy critic cycle, readiness focus, book switch absent", async () => {
    const db = createDocumentDb();
    seedMemory(db, {
      cycleCount: 23,
      brokerKind: "paper-local",
      positionsVerified: true,
      peakEquityUsd: 120_000,
      utcDay: { date: "2026-11-03", startEquityUsd: 101_000 },
      nextFocus: "READINESS TEL.OL. Size the buy.",
      lastReadiness: { symbol: "TEL.OL", status: "pending" },
      openPositions: [
        { symbol: "AAA.OL", qty: 5, avgCost: 10 },
        { symbol: "BBB.OL", qty: 2, avgCost: 50 },
        { symbol: "CCC.OL", qty: 1, avgCost: 70 },
      ],
      opportunities: [
        { symbol: "AAA.OL", archetype: "BUYBACK_ETF_DISLOCATION", sector: "Energy", score: 1 },
        { symbol: "TEL.OL", score: 2, type: "stock", signs: { FCFYieldCurrent: 0.05 } },
      ],
      policy: {
        nextViewId: "value-1y",
        rules: [
          { if: { reasonCode: "policy_avoid" }, then: "skip" },
          { if: { reasonCode: "policy_avoid" }, then: "skip" },
          { if: {}, then: "skip" },
          { if: { reasonCode: "filing_event_window" }, then: "skip" },
        ],
      },
      scorecard: { previews: 4, places: 2 },
      ibkr: { accountId: "DU1" },
    });
    seedJournal(db, [
      {
        kind: "decision",
        buydySymbol: "AAA.OL",
        payload: { viewId: "value-1y", reasonCodes: ["x_code"] },
      },
      {
        kind: "thesis",
        buydySymbol: "AAA.OL",
        payload: { side: "SELL", reasonCodes: ["stop_loss_breached"], oneLiner: "Stop hit." },
      },
      {
        kind: "thesis",
        buydySymbol: "BBB.OL",
        payload: { side: "BUY", reasonCodes: [] },
      },
      { kind: "outcome", buydySymbol: "OLD.OL", payload: { realizedPnlUsd: 12.5 } },
    ]);
    fs.writeFileSync(
      path.join(dir, "book.json"),
      JSON.stringify({ sales: [{ symbol: "OLD.OL", pnl: 12.5 }, { pnl: 1 }] })
    );
    fs.writeFileSync(
      path.join(dir, "picks.json"),
      JSON.stringify({ opportunities: [{ symbol: "FILE.OL", score: 0.1 }] })
    );
    const broker = paperBroker({
      positions: [{ symbol: "CCC.OL", quantity: 1, avgCostPrice: 70 }],
      fills: [
        { buydySymbol: "AAA.OL", side: "BUY", quantity: 5, limitPrice: 10, status: "filled" },
        { buydySymbol: "AAA.OL", side: "SELL", quantity: 5, limitPrice: 9, status: "filled" },
      ],
    });
    const out = await runScenario("verified", {
      db,
      ctx: {
        broker,
        result: {
          toolCalls: [
            {
              name: "assess_trade_decision",
              ok: true,
              arguments: { buydySymbol: "TEL.OL", side: "BUY" },
              resultSummary: { ok: true, reasons: [] },
            },
          ],
          stopReason: "max_iterations",
          answer: "Stopped: step cap",
        },
      },
    });
    matchSnapshot("verified.json", { ...out, files: files() });
  });

  it("logged-out IBKR keeps the stored book; repeated evidence sets the focus", async () => {
    const db = createDocumentDb();
    seedMemory(db, {
      cycleCount: 5,
      brokerKind: "ibkr-paper",
      positionsVerified: true,
      ibkr: { equity: 50_000, cash: 20_000, buyingPower: 40_000, accountId: "DU2" },
      openPositions: [{ symbol: "KEEP.US", qty: 4, avgCost: 25 }],
      openOrders: [{ symbol: "KEEP.US", side: "BUY", qty: 1, lmt: 24, status: "working" }],
      nextFocus: "Earlier focus.",
      investigating: "KEEP.US",
      trail: [{ tool: "get_company_deep_dive", symbol: "KEEP.US", ok: true }],
    });
    let snapshotCalls = 0;
    const broker = {
      kind: "ibkr-paper",
      async getAccountSummary() {
        snapshotCalls += 1;
        return {};
      },
      async listFills() {
        snapshotCalls += 1;
        return [];
      },
    };
    const out = await runScenario("ibkr", {
      db,
      ctx: {
        broker,
        ibkrReady: false,
        result: {
          toolCalls: [
            { name: "get_company_disclosures", ok: true, arguments: { buydySymbol: "KEEP.US" } },
            { name: "screen_stocks_heatmap", ok: false, arguments: { viewId: "top-triage-6m" } },
          ],
          stopReason: "quota_tokens_exceeded",
          passEnd: {
            reason: "REPEATED_EVIDENCE",
            symbol: "KEEP.US",
            tool: "filings",
            nextSymbol: "NEXT.US",
          },
        },
      },
    });
    assert.equal(snapshotCalls, 0);
    matchSnapshot("ibkr.json", { ...out, files: files() });
  });

  it("quota cut with no symbol and no view keeps the previous focus", async () => {
    const db = createDocumentDb();
    seedMemory(db, { cycleCount: 1, nextFocus: "Keep this focus.", lessons: ["old lesson"] });
    const out = await runScenario("cut", {
      db,
      ctx: {
        broker: null,
        result: {
          toolCalls: [{ name: "get_trader_memory", ok: true }],
          stopReason: "quota_tool_calls_exceeded",
        },
      },
    });
    matchSnapshot("cut.json", { ...out, files: files() });
  });

  it("quota cut on a view with no symbol steers off the view", async () => {
    const db = createDocumentDb();
    const out = await runScenario("view", {
      db,
      ctx: {
        broker: paperBroker({ account: { netLiquidationUsd: 0 } }),
        result: {
          toolCalls: [
            { name: "screen_stocks_heatmap", ok: true, arguments: { viewId: "top-triage-6m" } },
          ],
          stopReason: "max_iterations",
          researchClose: { symbol: "REJ.OL", status: "REJECTED", nextSymbol: null },
        },
      },
    });
    matchSnapshot("view.json", { ...out, files: files() });
  });
});
