import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  computeBookIntegrity,
  recordBookIntegrity,
  writeBookIntegrity,
  withLegacyHeldTheses,
} from "../../src/bookIntegrity.js";
import {
  inferBrokerExitReason,
  settleClosedTheses,
} from "../../src/persist/closeTheses.js";
import {
  managedSymbols,
  loadHoldingThesis,
  isLegacyCodeExit,
} from "../../src/runTraderPass.js";
import { verifyZeroInboundPosture } from "../../src/index.js";

const NOW = Date.parse("2026-12-01T15:00:00.000Z");
const DAY_AGO = new Date(NOW - 30 * 60 * 60 * 1000).toISOString();

function thesis(payload, createdAt = DAY_AGO) {
  return { createdAt, payload: { status: "open", side: "BUY", ...payload } };
}

const STOP = {
  ibkrOrderId: "101",
  symbol: "AAA.US",
  side: "SELL",
  orderType: "STP",
  timeInForce: "GTC",
  quantity: 10,
  auxPrice: 90,
};
const TARGET = {
  ibkrOrderId: "102",
  symbol: "AAA.US",
  side: "SELL",
  orderType: "LMT",
  timeInForce: "GTC",
  quantity: 10,
  limitPrice: 150,
};

const checks = (rows) =>
  rows.map((r) => `${r.check}:${r.symbol ?? "*"}`).sort();

describe("book integrity", () => {
  it("is clean for a protected agent position", () => {
    const rows = computeBookIntegrity({
      positions: [{ symbol: "AAA.US", quantity: 10, marketValueUsd: 1000 }],
      openOrders: [STOP, TARGET],
      theses: new Map([
        ["AAA.US", thesis({ plannedStopLoss: 90, brokerStopLossPrice: 90 })],
      ]),
      equityUsd: 100_000,
      limits: { maxPositionWeightPct: 10 },
      now: NOW,
    });
    assert.deepEqual(rows, []);
  });

  it("flags shorts, lost stops, quantity mismatches, drift, and orphans", () => {
    const rows = computeBookIntegrity({
      positions: [
        { symbol: "AAA.US", quantity: 10, marketValueUsd: 1000 },
        { symbol: "BBB.US", quantity: -5 },
        { symbol: "CCC.US", quantity: 4, marketValueUsd: 400 },
        { symbol: "DDD.US", quantity: 3, marketValueUsd: 30_000 },
        { symbol: "EXT.US", quantity: 1, marketValueUsd: 50 },
      ],
      openOrders: [
        { ...STOP, quantity: 6, auxPrice: 80 },
        { symbol: "FFF.US", side: "BUY" },
        { symbol: "FFF.US", side: "BUY" },
      ],
      theses: new Map([
        ["AAA.US", thesis({ plannedStopLoss: 95, brokerStopLossPrice: 80 })],
        ["CCC.US", thesis({ plannedStopLoss: 40, brokerStopLossPrice: 38 })],
        ["DDD.US", thesis({ plannedStopLoss: 9000 })],
        ["GONE.US", thesis({})],
        ["FFF.US", thesis({})],
      ]),
      equityUsd: 100_000,
      limits: { maxPositionWeightPct: 10 },
      now: NOW,
    });
    assert.deepEqual(checks(rows), [
      "code_stop_only:DDD.US",
      "duplicate_working_buy:FFF.US",
      "negative_position:BBB.US",
      "oversize_position:DDD.US",
      "position_without_thesis:EXT.US",
      "protection_qty_mismatch:AAA.US",
      "stop_drift:AAA.US",
      "thesis_without_position:GONE.US",
      "unprotected_position:CCC.US",
    ]);
    assert.equal(
      rows.find((r) => r.check === "negative_position").severity,
      "critical",
    );
  });

  it("flags an unreadable book, unknown ownership, a refused gate, a stale exit, and a failed settle", () => {
    const rows = computeBookIntegrity({
      positions: [{ symbol: "AAA.US", quantity: 10 }],
      openOrders: null,
      theses: null,
      gate: {
        ordersRequested: true,
        reasons: ["ibkr_account_is_paper"],
        brokerMode: "ibkr-live",
        realMoney: true,
      },
      settled: [
        { symbol: "ZZZ.US", result: "settle_failed", error: "db down" },
      ],
      now: NOW,
    });
    assert.deepEqual(checks(rows), [
      "live_gate_refused:*",
      "orders_unreadable:*",
      "ownership_unknown:*",
      "settle_failed:ZZZ.US",
    ]);
    const stale = computeBookIntegrity({
      positions: [{ symbol: "AAA.US", quantity: 10 }],
      openOrders: [STOP],
      theses: new Map([
        [
          "AAA.US",
          thesis({
            status: "invalidated",
            exitOrderAt: DAY_AGO,
            plannedStopLoss: 90,
          }),
        ],
      ]),
      now: NOW,
    });
    assert.deepEqual(checks(stale), ["exit_in_flight_stale:AAA.US"]);
  });

  it("merges passes: first seen, count, and resolution", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "book-integrity-"));
    const a = {
      id: "x:A",
      check: "stop_drift",
      severity: "warn",
      symbol: "A",
      detail: "d",
      evidence: {},
    };
    const b = {
      id: "y:*",
      check: "orders_unreadable",
      severity: "critical",
      symbol: null,
      detail: "d",
      evidence: {},
    };
    writeBookIntegrity([a, b], { dir, at: "t1" });
    const second = writeBookIntegrity([a], { dir, at: "t2" });
    assert.deepEqual(second.summary, { critical: 0, warn: 1, info: 0 });
    const byId = Object.fromEntries(second.rows.map((r) => [r.id, r]));
    assert.equal(byId["x:A"].seen, 2);
    assert.equal(byId["x:A"].at, "t1");
    assert.equal(byId["x:A"].lastSeen, "t2");
    assert.equal(byId["y:*"].resolvedAt, "t2");
    const file = JSON.parse(
      fs.readFileSync(path.join(dir, "book-integrity.json"), "utf8"),
    );
    assert.equal(file.rows[0].id, "x:A");
  });

  it("records from a live broker read and never throws", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "book-integrity-rec-"));
    const out = await recordBookIntegrity({
      broker: {
        kind: "ibkr-paper",
        getPositions: async () => [{ symbol: "AAA.US", quantity: -1 }],
        listOpenOrders: async () => {
          throw new Error("down");
        },
      },
      env: {},
      dir,
      userId: "u",
      listTheses: async () => new Map(),
    });
    assert.deepEqual(out.summary, { critical: 2, warn: 0, info: 0 });
    assert.equal(
      await recordBookIntegrity({
        broker: {
          getPositions: async () => {
            throw new Error("x");
          },
        },
        env: {},
        dir,
      }),
      null,
    );
  });
});

describe("duplicate exits", () => {
  it("flags two working exits on one position, held with or without a thesis line", () => {
    const exit = (id, limitPrice) => ({
      ibkrOrderId: id,
      symbol: "ALD.AU",
      side: "SELL",
      orderType: "LMT",
      timeInForce: "DAY",
      quantity: 195,
      limitPrice,
    });
    const rows = computeBookIntegrity({
      positions: [{ symbol: "ALD.AU", quantity: 195 }],
      openOrders: [exit("1", 39.06), exit("2", 36.8)],
      theses: new Map([
        [
          "ALD.AU",
          thesis({
            status: "invalidated",
            exitOrderAt: new Date(NOW - 3600_000).toISOString(),
          }),
        ],
      ]),
      now: NOW,
    });
    assert.deepEqual(checks(rows), ["duplicate_exit:ALD.AU"]);
    assert.equal(rows[0].severity, "critical");
    assert.deepEqual(rows[0].evidence.orderIds, ["1", "2"]);
  });
});

describe("closed theses settle", () => {
  it("infers the exit from the last sell fill", () => {
    const payload = {
      plannedStopLoss: 90,
      plannedTakeProfit: 150,
      brokerStopLossPrice: 900,
      priceCurrency: "NOK",
    };
    assert.equal(
      inferBrokerExitReason(
        payload,
        [
          {
            buydySymbol: "AAA.US",
            side: "SELL",
            localPrice: 905,
            limitPrice: 95,
          },
        ],
        "aaa.us",
      ),
      "stop_loss_breached",
    );
    assert.equal(
      inferBrokerExitReason(
        payload,
        [{ buydySymbol: "AAA.US", side: "SELL", limitPrice: 149 }],
        "AAA.US",
      ),
      "take_profit_reached",
    );
    assert.equal(
      inferBrokerExitReason(
        payload,
        [{ buydySymbol: "AAA.US", side: "SELL", limitPrice: 120 }],
        "AAA.US",
      ),
      "broker_exit",
    );
    assert.equal(inferBrokerExitReason(payload, [], "AAA.US"), "broker_exit");
  });

  it("closes a code exit, settles a broker exit with a cooldown, and reports failures", async () => {
    const now = new Date(NOW);
    const journal = {
      "AAA.US": [
        thesis({
          status: "invalidated",
          exitOrderAt: DAY_AGO,
          exitReason: "thesis_dcf_broken",
        }),
      ],
      "BBB.US": [thesis({ plannedStopLoss: 90 })],
      "CCC.US": [],
    };
    const upserts = [];
    const cooldowns = [];
    const out = await settleClosedTheses(
      [
        { buydySymbol: "AAA.US" },
        { buydySymbol: "BBB.US" },
        { buydySymbol: "CCC.US" },
        { buydySymbol: "DDD.US" },
      ],
      [{ buydySymbol: "BBB.US", side: "SELL", limitPrice: 89 }],
      { userId: "u" },
      {
        now,
        list: async ({ symbol }) => {
          if (symbol === "DDD.US") throw new Error("db down");
          return journal[symbol];
        },
        upsert: async (t) => upserts.push(t),
        cooldown: async (c) => cooldowns.push(c),
      },
    );
    assert.deepEqual(out, [
      {
        symbol: "AAA.US",
        result: "code_exit_closed",
        reason: "thesis_dcf_broken",
      },
      {
        symbol: "BBB.US",
        result: "broker_exit_closed",
        reason: "stop_loss_breached",
      },
      { symbol: "CCC.US", result: "no_agent_thesis" },
      { symbol: "DDD.US", result: "settle_failed", error: "db down" },
    ]);
    assert.equal(upserts[0].closedAt, now.toISOString());
    assert.equal(upserts[0].exitOrderAt, undefined);
    assert.equal(upserts[1].exitReason, "stop_loss_breached");
    assert.deepEqual(cooldowns, [
      { symbol: "BBB.US", soldAt: now, exitReason: "stop_loss_breached" },
    ]);
  });
});

describe("position ownership scope", () => {
  const theses = async () => new Map([["AAA.US", {}]]);

  it("manages only agent symbols on a broker account", async () => {
    const set = await managedSymbols(
      { broker: { kind: "ibkr-paper" }, listActiveTheses: theses },
      {},
    );
    assert.deepEqual([...set], ["AAA.US"]);
    assert.equal(
      await managedSymbols(
        { broker: { kind: "paper-local" }, listActiveTheses: theses },
        {},
      ),
      null,
    );
    assert.equal(
      await managedSymbols(
        { broker: { kind: "ibkr-paper" }, listActiveTheses: theses },
        { AGENT_POSITION_SCOPE: "all" },
      ),
      null,
    );
  });

  const legacySell = (symbol) => ({
    buydySymbol: symbol,
    payload: {
      status: "invalidated",
      side: "SELL",
      closedAt: null,
      plannedStopLoss: 1,
    },
  });

  it("keeps a held legacy code exit (no exitOrderAt) as the agent's own", async () => {
    const byThesis = {
      "ALD.AU": legacySell("ALD.AU"),
      "EXT.US": null,
      "DONE.US": {
        payload: {
          status: "invalidated",
          side: "SELL",
          closedAt: "2026-12-01",
        },
      },
    };
    const set = await managedSymbols(
      {
        broker: { kind: "ibkr-paper" },
        listActiveTheses: theses,
        loadHoldingThesis: async (sym) => byThesis[sym] ?? null,
      },
      {},
      { heldSymbols: ["ald.au", "EXT.US", "DONE.US", "AAA.US"] },
    );
    assert.deepEqual([...set].sort(), ["AAA.US", "ALD.AU"]);
  });

  it("legacy exit is managed only when it is the newest row and unstamped", async () => {
    assert.equal(isLegacyCodeExit(legacySell("X")), true);
    assert.equal(
      isLegacyCodeExit({
        payload: { status: "invalidated", side: "SELL", exitOrderAt: "t" },
      }),
      false,
    );
    assert.equal(
      isLegacyCodeExit({ payload: { status: "invalidated", side: "BUY" } }),
      false,
    );
    const newestLegacy = await loadHoldingThesis("ALD.AU", {
      listEntries: async () => [
        legacySell("ALD.AU"),
        { payload: { status: "closed" } },
      ],
    });
    assert.equal(newestLegacy.payload.side, "SELL");
    const olderLegacy = await loadHoldingThesis("ALD.AU", {
      listEntries: async () => [
        { payload: { status: "closed" } },
        legacySell("ALD.AU"),
      ],
    });
    assert.equal(olderLegacy, null);
  });

  it("throws when ownership cannot be read", async () => {
    await assert.rejects(
      managedSymbols(
        {
          broker: { kind: "ibkr-live" },
          listActiveTheses: async () => {
            throw new Error("mongo down");
          },
        },
        {},
      ),
      /mongo down/,
    );
  });
});

describe("posture arms orders only through the live gate", () => {
  const base = {
    AGENT_LLM_PROVIDER: "ollama",
    OLLAMA_BASE_URL: "http://127.0.0.1:11434",
    IBKR_GATEWAY_URL: "https://127.0.0.1:5000",
  };

  it("keeps orders off when the live env disagrees", () => {
    const out = verifyZeroInboundPosture({
      ...base,
      AGENT_BROKER_MODE: "ibkr-live",
      IBKR_TRADING_MODE: "live",
      IBKR_ACCOUNT_ID: "DU1",
      AGENT_ALLOW_ORDER_PLACEMENT: "true",
    });
    assert.equal(out.allowOrderPlacement, false);
    assert.ok(out.liveGate.reasons.includes("ibkr_account_is_paper"));
  });

  it("arms paper orders with the flag alone", () => {
    const out = verifyZeroInboundPosture({
      ...base,
      AGENT_BROKER_MODE: "ibkr-paper",
      AGENT_ALLOW_ORDER_PLACEMENT: "true",
    });
    assert.equal(out.allowOrderPlacement, true);
    assert.equal(out.liveGate.realMoney, false);
  });
});

describe("book check ownership of legacy code exits", () => {
  it("counts a held legacy code SELL as agent-owned, not position_without_thesis", async () => {
    const legacy = {
      payload: { status: "invalidated", side: "SELL", closedAt: null },
    };
    const newest = { "ALD.AU": legacy, "EXT.US": null, "GONE.US": legacy };
    const theses = await withLegacyHeldTheses(
      new Map([["AAA.US", {}]]),
      [
        { symbol: "ALD.AU", quantity: 195 },
        { symbol: "EXT.US", quantity: 10 },
        { symbol: "GONE.US", quantity: 0 },
      ],
      async (sym) => newest[sym] ?? null,
    );
    assert.deepEqual([...theses.keys()].sort(), ["AAA.US", "ALD.AU"]);
    assert.equal(await withLegacyHeldTheses(null, [], async () => null), null);
  });
});
