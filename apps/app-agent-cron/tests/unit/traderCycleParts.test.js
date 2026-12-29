/**
 * Pins the parts split out of runTraderCycle: audit rows (trace contract), the prompt's
 * logged-out note, the IBKR symbol-repair wrapper, the live-book read, and seat writes.
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  cycleDoneRow,
  cycleStartRow,
  indexLoadRow,
  liveShockRow,
  policyRow,
} from "../../src/cycle/cycleAuditRows.js";
import {
  applySessionTrace,
  createCycleBroker,
  createCycleDataProvider,
  reportedIbkrReady,
} from "../../src/cycle/cycleBroker.js";
import { buildTraderUserMessage, IBKR_LOGGED_OUT_NOTE } from "../../src/cycle/cyclePrompt.js";
import { createCycleState, memoryBlocksBuys, occupiedList } from "../../src/cycle/cycleState.js";
import { loadLiveBook } from "../../src/cycle/liveBook.js";

let dir;
const prevDir = process.env.AGENT_AUDIT_LOG_DIR;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cycle-parts-"));
  process.env.AGENT_AUDIT_LOG_DIR = dir;
});
after(() => {
  if (prevDir == null) delete process.env.AGENT_AUDIT_LOG_DIR;
  else process.env.AGENT_AUDIT_LOG_DIR = prevDir;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("cycle audit rows", () => {
  it("keeps the trace field names and order", () => {
    assert.deepEqual(indexLoadRow({ ok: false, count: 0, error: "down" }), {
      kind: "index_load",
      ok: false,
      count: 0,
      error: "down",
    });
    assert.deepEqual(liveShockRow({ promoted: 0 }), {
      kind: "live_shock",
      skipped: null,
      promoted: 0,
      cleared: null,
      watched: null,
      checked: null,
      quoteFailures: null,
      error: null,
    });
    const start = cycleStartRow({
      broker: { kind: "ibkr-paper" },
      dataProvider: { kind: "api" },
      allowOrderPlacement: true,
      traderPolicy: { nextViewId: "v", liveRules: [1, 2], avoidSymbols: ["X"] },
      ibkrReady: false,
      haltActive: true,
    });
    assert.deepEqual(Object.keys(start), [
      "kind",
      "brokerKind",
      "dataProviderKind",
      "allowOrderPlacement",
      "nextViewId",
      "liveRuleCount",
      "avoidCount",
      "ibkrReady",
      "executionBroker",
      "haltActive",
      "accountId",
    ]);
    assert.equal(start.accountId, null);
    assert.equal(start.liveRuleCount, 2);
    assert.equal(start.executionBroker, "ibkr-paper");

    const done = cycleDoneRow({
      result: {
        toolCalls: [{}, {}],
        usage: { inputTokens: 5 },
        quotas: {},
        stopReason: "stop",
      },
      durationMs: 9,
      broker: { kind: "paper-local" },
      allowOrderPlacement: false,
      outcome: { caseSymbol: "A.US", stopReason: "override" },
    });
    assert.equal(done.toolCount, 2);
    assert.equal(done.read, 5);
    assert.equal(done.write, 0);
    assert.equal(done.stepCap, null);
    assert.equal(done.stopReason, "override", "case outcome spreads last");

    const policy = policyRow({
      learnedPolicy: {
        nextViewId: "v",
        liveReasonCodes: [],
        liveRules: [],
        avoidSymbols: [],
        cycleCount: 3,
      },
      durationMs: 1,
      persist: {
        memory: {
          opportunities: [{ symbol: "A.US", score: 0 }],
          nextFocus: "",
        },
        halt: { active: false },
      },
      outcome: { halt: "ignored" },
    });
    assert.deepEqual(policy.opportunities, [
      { symbol: "A.US", type: "stock", score: 0, reason: "", compared: [] },
    ]);
    assert.equal(policy.nextFocus, null);
    assert.deepEqual(policy.halt, { active: false }, "persist halt wins over the outcome");
    const noPersist = policyRow({
      learnedPolicy: { liveRules: [], avoidSymbols: [] },
      durationMs: 1,
      persist: null,
      outcome: {},
    });
    assert.equal(noPersist.halt, null);
    assert.deepEqual(noPersist.opportunities, []);
  });
});

describe("cycle broker setup", () => {
  it("prefers the injected data provider and broker", () => {
    const provider = { kind: "fixture" };
    assert.equal(createCycleDataProvider({ dataProvider: provider }, {}, null), provider);
    const broker = { kind: "paper-local" };
    const made = createCycleBroker({ broker }, {}, provider);
    assert.equal(made.broker, broker);
    assert.equal(made.brokerIsIbkr, false);
  });

  it("wraps IBKR position reads; an unrepaired read is returned as-is without a re-read", async () => {
    let reads = 0;
    const remembered = [];
    const rows = [{ conid: 42, symbol: "AAPL.US", quantity: 1 }];
    const broker = {
      kind: "ibkr-paper",
      async getPositions() {
        reads += 1;
        return rows;
      },
      rememberInstrument(conid, symbol) {
        remembered.push([conid, symbol]);
      },
    };
    const original = broker.getPositions;
    const made = createCycleBroker({ broker }, {}, { kind: "fixture" });
    assert.equal(made.brokerIsIbkr, true);
    assert.equal(made.brokerKind, "ibkr-paper");
    assert.notEqual(broker.getPositions, original);
    assert.equal(await broker.getPositions(), rows);
    assert.equal(reads, 1);
    assert.deepEqual(remembered, []);
  });

  it("leaves a non-IBKR broker's position read alone", () => {
    const broker = {
      kind: "paper-local",
      getPositions() {},
      rememberInstrument() {},
    };
    const original = broker.getPositions;
    createCycleBroker({ broker }, {}, { kind: "fixture" });
    assert.equal(broker.getPositions, original);
  });

  it("reports IBKR readiness and the first trace events per session", () => {
    assert.equal(reportedIbkrReady({ broker: "paper" }), true);
    assert.equal(reportedIbkrReady({ broker: "ibkr", ready: false }), false);
    const seen = [];
    applySessionTrace({ apply: (event) => seen.push(event) }, { broker: "paper" });
    applySessionTrace({ apply: (event) => seen.push(event) }, { broker: "ibkr", ready: false });
    applySessionTrace({ apply: (event) => seen.push(event) }, { broker: "ibkr", ready: true });
    assert.deepEqual(seen, ["paper_local", "session_down", "prep", "session_ready", "prep"]);
  });
});

describe("cycle state and prompt", () => {
  it("blocks buys on a memory halt unless the reason is an expired IBKR session", () => {
    const state = createCycleState();
    assert.equal(memoryBlocksBuys(state), false);
    state.memoryHaltActive = true;
    state.memoryHaltReason = "daily_loss";
    assert.equal(memoryBlocksBuys(state), true);
    state.memoryHaltReason = "ibkr_expired";
    assert.equal(memoryBlocksBuys(state), false);
    state.heldSymbolList = ["A.US"];
    state.workingSymbolList = ["B.US"];
    assert.deepEqual(occupiedList(state), ["A.US", "B.US"]);
  });

  it("adds the logged-out note only for a down IBKR session", () => {
    const state = createCycleState();
    const at = new Date("2026-11-03T15:00:00.000Z");
    const down = buildTraderUserMessage(state, { broker: "ibkr", ready: false }, at);
    const up = buildTraderUserMessage(state, { broker: "ibkr", ready: true }, at);
    const paper = buildTraderUserMessage(state, { broker: "paper", ready: false }, at);
    assert.ok(down.includes(IBKR_LOGGED_OUT_NOTE.trim()));
    assert.ok(!up.includes("IBKR gateway session is logged out"));
    assert.ok(!paper.includes("IBKR gateway session is logged out"));
  });
});

describe("live book read", () => {
  it("does nothing while the session cannot trade", async () => {
    const state = createCycleState();
    let called = false;
    await loadLiveBook(state, {
      canTrade: false,
      broker: {
        getPositions() {
          called = true;
          return [];
        },
      },
    });
    assert.equal(called, false);
    assert.equal(state.livePositionsLoaded, false);
  });

  it("loads a live book with holdings and writes book.json", async () => {
    const state = createCycleState();
    await loadLiveBook(state, {
      canTrade: true,
      broker: {
        async listOpenOrders() {
          return [{ symbol: "B.US", side: "BUY", quantity: 2, limitPrice: 10 }];
        },
        async getPositions() {
          return [{ symbol: "A.US", quantity: 3, avgPrice: 5 }];
        },
        async getAccountSummary() {
          throw new Error("summary down");
        },
      },
    });
    assert.equal(state.livePositionsLoaded, true);
    assert.equal(state.liveAccountSummary, null);
    assert.equal(state.initialOpenOrders.length, 1);
    assert.deepEqual(state.workingSymbolList, ["B.US"]);
    const book = JSON.parse(fs.readFileSync(path.join(dir, "book.json"), "utf8"));
    assert.equal(book.positions.length, 1);
  });

  it("keeps the stored book when the live read is empty and unproven", async () => {
    fs.writeFileSync(
      path.join(dir, "book.json"),
      JSON.stringify({ positions: [{ symbol: "KEEP.US", qty: 1 }] })
    );
    const state = createCycleState();
    await loadLiveBook(state, {
      canTrade: true,
      broker: {
        async getPositions() {
          return [];
        },
        async getAccountSummary() {
          return { netLiquidationUsd: 0 };
        },
      },
    });
    assert.equal(state.livePositionsLoaded, false);
    assert.deepEqual(state.liveAccountSummary, { netLiquidationUsd: 0 });
    const book = JSON.parse(fs.readFileSync(path.join(dir, "book.json"), "utf8"));
    assert.equal(book.positions[0].symbol, "KEEP.US");
  });

  it("swallows a positions failure and keeps state empty", async () => {
    const state = createCycleState();
    await loadLiveBook(state, {
      canTrade: true,
      broker: {
        async getPositions() {
          throw new Error("gateway 500");
        },
      },
    });
    assert.equal(state.livePositionsLoaded, false);
    assert.deepEqual(state.initialHeldPositions, []);
  });
});
