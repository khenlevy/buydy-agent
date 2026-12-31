import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertLiveOrderArmed,
  evaluateLiveTradingGate,
  guardRealMoneyAdapter,
  isRealMoneyBroker,
  resolvePositionScope,
} from "../../src/execution/liveTradingGate.js";
import {
  classifyWorkingSellOrders,
  isProtectiveExitOrder,
} from "../../src/decisions/portfolio/workingExitOrders.js";
import {
  evaluateHoldingHealth,
  loadBrokerPortfolioSnapshot,
} from "../../src/decisions/portfolioManager.js";
import { executeOpenMarketSell } from "../../src/decisions/openMarketBuy.js";
import { createBrokerTools } from "../../src/tools/brokerTools.js";
import { thesisPayloadFromInput } from "../../src/journal/agentTraderJournal.js";

/** Monday 11:00 New York: the US session is open. */
const NOW = new Date("2026-06-15T15:00:00.000Z");

const ARMED_LIVE = Object.freeze({
  AGENT_BROKER_MODE: "ibkr-live",
  IBKR_TRADING_MODE: "live",
  IBKR_ACCOUNT_ID: "U1234567",
  AGENT_ALLOW_ORDER_PLACEMENT: "true",
  AGENT_RISK_MAX_OPEN_POSITIONS: "8",
  AGENT_RISK_MAX_DAILY_LOSS_USD: "500",
  AGENT_RISK_MAX_DRAWDOWN_PCT: "10",
  AGENT_RISK_REQUIRE_STOP_LOSS: "true",
});

describe("live trading gate", () => {
  it("arms only when every env value agrees", () => {
    const gate = evaluateLiveTradingGate(ARMED_LIVE);
    assert.equal(gate.realMoney, true);
    assert.equal(gate.armed, true);
    assert.deepEqual(gate.reasons, []);
    assert.equal(gate.positionScope, "agent");
  });

  it("names each missing piece and never arms on a partial env", () => {
    const drop = (key, value) =>
      evaluateLiveTradingGate({ ...ARMED_LIVE, [key]: value });
    assert.deepEqual(drop("IBKR_TRADING_MODE", "paper").reasons, [
      "ibkr_trading_mode_not_live",
    ]);
    assert.deepEqual(drop("IBKR_ACCOUNT_ID", "").reasons, [
      "ibkr_account_missing",
    ]);
    assert.deepEqual(drop("IBKR_ACCOUNT_ID", "DU999").reasons, [
      "ibkr_account_is_paper",
    ]);
    const off = drop("AGENT_ALLOW_ORDER_PLACEMENT", "false");
    assert.equal(off.armed, false);
    assert.deepEqual(off.reasons, ["order_placement_off"]);
    assert.deepEqual(drop("AGENT_RISK_MAX_OPEN_POSITIONS", "0").reasons, [
      "brake_max_open_positions_unset",
    ]);
    assert.equal(
      evaluateLiveTradingGate({
        ...ARMED_LIVE,
        AGENT_RISK_MAX_DAILY_LOSS_USD: "0",
        AGENT_RISK_MAX_DAILY_LOSS_PCT: "3",
      }).armed,
      true
    );
    assert.deepEqual(drop("AGENT_RISK_MAX_DAILY_LOSS_USD", "").reasons, [
      "brake_max_daily_loss_unset",
    ]);
    assert.deepEqual(drop("AGENT_RISK_MAX_DRAWDOWN_PCT", "").reasons, [
      "brake_max_drawdown_unset",
    ]);
    assert.deepEqual(drop("AGENT_RISK_REQUIRE_STOP_LOSS", "false").reasons, [
      "brake_require_stop_loss_off",
    ]);
    assert.deepEqual(drop("AGENT_POSITION_SCOPE", "all").reasons, [
      "position_scope_all_on_live",
    ]);
  });

  it("treats every paper mode as paper and flags a stray live trading mode", () => {
    const paper = evaluateLiveTradingGate({
      AGENT_BROKER_MODE: "ibkr-paper",
      AGENT_ALLOW_ORDER_PLACEMENT: "true",
    });
    assert.equal(paper.realMoney, false);
    assert.equal(paper.armed, true);
    const stray = evaluateLiveTradingGate({
      AGENT_BROKER_MODE: "ibkr-paper",
      IBKR_TRADING_MODE: "live",
      AGENT_ALLOW_ORDER_PLACEMENT: "true",
    });
    assert.equal(stray.armed, false);
    assert.deepEqual(stray.reasons, [
      "ibkr_trading_mode_live_without_live_broker",
    ]);
    assert.equal(evaluateLiveTradingGate({}).brokerMode, "paper-local");
    assert.equal(evaluateLiveTradingGate({}).realMoney, false);
  });

  it("scopes positions to the agent on every broker account", () => {
    assert.equal(resolvePositionScope({}, "paper-local"), "all");
    assert.equal(resolvePositionScope({}, "ibkr-paper"), "agent");
    assert.equal(
      resolvePositionScope({ AGENT_POSITION_SCOPE: "all" }, "ibkr-paper"),
      "all",
    );
    assert.equal(resolvePositionScope({}, "ibkr-live"), "agent");
  });

  it("throws LIVE_TRADING_NOT_ARMED with the reasons", () => {
    assert.equal(assertLiveOrderArmed(ARMED_LIVE).armed, true);
    assert.throws(
      () =>
        assertLiveOrderArmed(
          { ...ARMED_LIVE, IBKR_ACCOUNT_ID: "DU1" },
          "cancelOrder",
        ),
      (error) =>
        error.code === "LIVE_TRADING_NOT_ARMED" &&
        /cancelOrder/.test(error.message) &&
        error.reasons.includes("ibkr_account_is_paper"),
    );
  });

  it("re-reads the env on every order write of a real-money adapter", async () => {
    const env = { ...ARMED_LIVE };
    const calls = [];
    const adapter = guardRealMoneyAdapter(
      {
        kind: "ibkr-live",
        tradingMode: "live",
        placeOrder: async (o) => calls.push(["place", o]),
        cancelOrder: async (id) => calls.push(["cancel", id]),
        modifyStopOrder: async (o) => calls.push(["modify", o]),
        getPositions: async () => [],
      },
      env,
    );
    assert.equal(adapter.realMoney, true);
    await adapter.placeOrder({ q: 1 });
    await adapter.cancelOrder("7");
    env.AGENT_ALLOW_ORDER_PLACEMENT = "false";
    await assert.rejects(adapter.placeOrder({ q: 2 }), {
      code: "LIVE_TRADING_NOT_ARMED",
    });
    await assert.rejects(adapter.cancelOrder("8"), {
      code: "LIVE_TRADING_NOT_ARMED",
    });
    await assert.rejects(adapter.modifyStopOrder({}), {
      code: "LIVE_TRADING_NOT_ARMED",
    });
    assert.deepEqual(await adapter.getPositions(), []);
    assert.deepEqual(calls, [
      ["place", { q: 1 }],
      ["cancel", "7"],
    ]);
  });

  it("leaves a paper adapter untouched", () => {
    const place = async () => "ok";
    const paper = guardRealMoneyAdapter(
      { kind: "ibkr-paper", tradingMode: "paper", placeOrder: place },
      {},
    );
    assert.equal(paper.placeOrder, place);
    assert.equal(paper.realMoney, undefined);
    assert.equal(isRealMoneyBroker({ kind: "bybit-live" }), true);
    assert.equal(isRealMoneyBroker({ kind: "paper-local" }), false);
    assert.equal(isRealMoneyBroker(null), false);
  });

  it("never gives the model an order tool on a real-money broker", () => {
    const broker = {
      kind: "ibkr-live",
      tradingMode: "live",
      userId: "local-owner",
      tenantId: "local-owner",
      getAccountSummary: async () => ({}),
      getPositions: async () => [],
      placeOrder: async () => ({}),
      previewOrder: async () => ({}),
    };
    const names = createBrokerTools(broker, { allowOrderPlacement: true }).map(
      (t) => t.name,
    );
    assert.equal(names.includes("place_limit_order"), false);
    assert.ok(names.includes("preview_limit_order"));
  });
});

const STOP = {
  ibkrOrderId: "101",
  symbol: "AAA.US",
  side: "SELL",
  orderType: "STP",
  timeInForce: "GTC",
  parentId: "100",
};
const TARGET = {
  ibkrOrderId: "102",
  symbol: "AAA.US",
  side: "SELL",
  orderType: "LMT",
  timeInForce: "GTC",
  parentId: "100",
};
const DAY_EXIT = {
  ibkrOrderId: "200",
  symbol: "AAA.US",
  side: "SELL",
  orderType: "LMT",
  timeInForce: "DAY",
};

describe("working exit orders", () => {
  it("splits broker protection from an exit already in flight", () => {
    assert.equal(isProtectiveExitOrder(STOP), true);
    assert.equal(
      isProtectiveExitOrder({
        side: "SELL",
        orderType: "LMT",
        timeInForce: "GTC",
      }),
      true,
    );
    assert.equal(isProtectiveExitOrder(DAY_EXIT), false);
    assert.equal(isProtectiveExitOrder({ ...STOP, side: "BUY" }), false);
    const out = classifyWorkingSellOrders(
      [STOP, TARGET, DAY_EXIT, { ...STOP, symbol: "BBB.US", ibkrOrderId: "9" }],
      "aaa.us",
    );
    assert.deepEqual(out.protectiveIds, ["101", "102"]);
    assert.equal(out.inFlight.length, 1);
    assert.equal(out.stopOrder, STOP);
    assert.deepEqual(
      classifyWorkingSellOrders(undefined, "AAA.US").protectiveIds,
      [],
    );
  });

  it("holds on an exit in flight and skips price exits the broker already guards", () => {
    const company = {
      metrics: {
        valuationDCF: {
          quality: "HIGH",
          currentPrice: 100,
          fairValue: 200,
          upsidePct: 0.6,
        },
      },
    };
    const thesis = {
      payload: { plannedStopLoss: 105, plannedTakeProfit: 95, upsidePct: 0.6 },
    };
    const position = { symbol: "AAA.US", quantity: 2 };
    const inFlight = evaluateHoldingHealth({
      position,
      company,
      thesis,
      openOrders: [DAY_EXIT],
      now: NOW,
    });
    assert.equal(inFlight.action, "HOLD");
    assert.deepEqual(inFlight.reasons, ["working_sell_exists"]);

    const guarded = evaluateHoldingHealth({
      position,
      company,
      thesis,
      openOrders: [STOP, TARGET],
      now: NOW,
    });
    assert.equal(guarded.action, "HOLD");
    assert.equal(guarded.brokerProtected, true);
    assert.deepEqual(guarded.cancelOrderIds, ["101", "102"]);
    assert.equal(guarded.brokerStopOrder, STOP);

    const bare = evaluateHoldingHealth({
      position,
      company,
      thesis,
      openOrders: [],
      now: NOW,
    });
    assert.equal(bare.action, "SELL");
    assert.deepEqual(bare.reasons, [
      "stop_loss_breached",
      "take_profit_reached",
    ]);
  });

  it("still sells a broken thesis under broker protection and names what to cancel", () => {
    const out = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 2 },
      company: {
        metrics: {
          valuationDCF: {
            quality: "HIGH",
            currentPrice: 100,
            fairValue: 90,
            upsidePct: -0.1,
          },
        },
      },
      openOrders: [STOP, TARGET],
      now: NOW,
    });
    assert.equal(out.action, "SELL");
    assert.ok(out.reasons.includes("thesis_dcf_broken"));
    assert.deepEqual(out.cancelOrderIds, ["101", "102"]);
  });
});

describe("strict order book on the execution path", () => {
  it("throws on an unreadable order book only when strict", async () => {
    const broker = {
      getAccountSummary: async () => ({ cash: 10 }),
      getPositions: async () => [],
      listOpenOrders: async () => {
        throw Object.assign(new Error("down"), {
          code: "IBKR_OPEN_ORDERS_UNREADABLE",
        });
      },
    };
    const loose = await loadBrokerPortfolioSnapshot(broker);
    assert.deepEqual(loose.openOrders, []);
    await assert.rejects(
      loadBrokerPortfolioSnapshot(broker, { throwOnAccountError: true }),
      /down/,
    );
  });
});

describe("cancel protection, then sell", () => {
  const brokenProvider = {
    getCompanyDeepDive: async () => ({
      companies: [
        {
          symbol: "AAA.US",
          metrics: {
            valuationDCF: {
              quality: "HIGH",
              fairValue: 90,
              currentPrice: 100,
              upsidePct: -0.1,
            },
          },
        },
      ],
    }),
  };
  const position = { symbol: "AAA.US", quantity: 2 };

  function bookBroker({ cancel, afterCancel = [] } = {}) {
    const log = [];
    let cancelled = false;
    return {
      log,
      getAccountSummary: async () => ({ cash: 1000 }),
      getPositions: async () => [position],
      listOpenOrders: async () => (cancelled ? afterCancel : [STOP, TARGET]),
      ...(cancel === null
        ? {}
        : {
            cancelOrder: async (id, meta) => {
              log.push(["cancel", id, meta.buydySymbol]);
              if (cancel) await cancel(id);
              cancelled = true;
            },
          }),
      placeOrder: async (o) => {
        log.push(["place", o.side, o.quantity]);
        return { status: "filled" };
      },
    };
  }

  const sell = (broker) =>
    executeOpenMarketSell({
      position,
      now: NOW,
      allowOrderPlacement: true,
      provider: brokenProvider,
      broker,
      saveThesis: async () => {},
    });

  it("cancels the stop and target, confirms on a fresh read, then sells", async () => {
    const broker = bookBroker();
    const out = await sell(broker);
    assert.equal(out.placed, true);
    assert.deepEqual(broker.log, [
      ["cancel", "101", "AAA.US"],
      ["cancel", "102", "AAA.US"],
      ["place", "SELL", 2],
    ]);
  });

  it("counts an order that already ended as cancelled", async () => {
    const broker = bookBroker({
      cancel: async (id) => {
        if (id === "102") throw new Error("OrderID 102 doesn't exist");
      },
    });
    assert.equal((await sell(broker)).placed, true);
  });

  it("refuses and keeps the shares when protection cannot be cleared", async () => {
    const unsupported = await sell(bookBroker({ cancel: null }));
    assert.equal(unsupported.placed, false);
    assert.equal(unsupported.reason, "protective_cancel_unsupported");

    const failed = bookBroker({
      cancel: async () => {
        throw new Error("Order is locked");
      },
    });
    const failedOut = await sell(failed);
    assert.equal(failedOut.reason, "protective_cancel_failed");
    assert.equal(
      failed.log.some(([k]) => k === "place"),
      false,
    );

    const pending = bookBroker({ afterCancel: [STOP] });
    const pendingOut = await sell(pending);
    assert.equal(pendingOut.reason, "protective_cancel_pending");
    assert.deepEqual(pendingOut.cancel.remaining, ["101"]);
    assert.equal(
      pending.log.some(([k]) => k === "place"),
      false,
    );
  });
});

describe("thesis payload merge", () => {
  const stored = {
    side: "BUY",
    dcfQuality: "HIGH",
    upsidePct: 0.6,
    reasonCodes: ["entry"],
    oneLiner: "cheap",
    plannedStopLoss: 80,
    plannedTakeProfit: 150,
    brokerStopLossPrice: 79.5,
    entryPrice: 100,
    entryAt: "2026-05-01T00:00:00.000Z",
    priceCurrency: "USD",
    status: "open",
  };

  it("a stop ratchet keeps the target and the entry facts", () => {
    const out = thesisPayloadFromInput(
      { status: "open", plannedStopLoss: 102 },
      stored,
    );
    assert.equal(out.plannedStopLoss, 102);
    assert.equal(out.plannedTakeProfit, 150);
    assert.equal(out.upsidePct, 0.6);
    assert.equal(out.dcfQuality, "HIGH");
    assert.equal(out.brokerStopLossPrice, 79.5);
    assert.deepEqual(out.reasonCodes, ["entry"]);
    assert.equal(out.oneLiner, "cheap");
  });

  it("a sell keeps the stop, entry, and upside and records the exit", () => {
    const out = thesisPayloadFromInput(
      {
        side: "SELL",
        status: "invalidated",
        reasonCodes: ["thesis_dcf_broken"],
        exitOrderAt: "2026-06-15T15:00:00.000Z",
        exitReason: "thesis_dcf_broken",
      },
      stored,
    );
    assert.equal(out.side, "SELL");
    assert.equal(out.plannedStopLoss, 80);
    assert.equal(out.entryPrice, 100);
    assert.equal(out.upsidePct, 0.6);
    assert.equal(out.exitReason, "thesis_dcf_broken");
    assert.equal(out.closedAt, null);
  });

  it("an explicit null clears a field", () => {
    assert.equal(
      thesisPayloadFromInput({ plannedTakeProfit: null }, stored)
        .plannedTakeProfit,
      null,
    );
  });
});

describe("one exit per name per session", () => {
  const brokenProvider = {
    getCompanyDeepDive: async () => ({
      companies: [
        {
          symbol: "AAA.US",
          metrics: {
            valuationDCF: {
              quality: "LOW",
              fairValue: 90,
              currentPrice: 100,
              upsidePct: -0.1,
            },
          },
        },
      ],
    }),
  };
  const position = { symbol: "AAA.US", quantity: 2 };
  const inFlight = (hoursAgo) => ({
    payload: {
      status: "invalidated",
      side: "SELL",
      exitOrderAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
      closedAt: null,
    },
  });

  function run(thesis) {
    const placed = [];
    return executeOpenMarketSell({
      position,
      now: NOW,
      allowOrderPlacement: true,
      provider: brokenProvider,
      thesis,
      saveThesis: async () => {},
      broker: {
        getAccountSummary: async () => ({ cash: 1000 }),
        getPositions: async () => [position],
        // The book reads empty, as IBKR answered right after a session re-auth.
        listOpenOrders: async () => [],
        placeOrder: async (o) => {
          placed.push(o);
          return { status: "submitted" };
        },
      },
    }).then((out) => ({ out, placed }));
  }

  it("refuses a second SELL while the first exit can still be working", async () => {
    const { out, placed } = await run(inFlight(1.2));
    assert.equal(out.placed, false);
    assert.equal(out.reason, "exit_order_recent");
    assert.equal(out.recentExit.ageHours, 1.2);
    assert.equal(placed.length, 0);
  });

  it("re-sends once the DAY order has surely ended, or when the exit is closed", async () => {
    assert.equal((await run(inFlight(11))).out.placed, true);
    const closed = inFlight(1);
    closed.payload.closedAt = NOW.toISOString();
    assert.equal((await run(closed)).out.placed, true);
  });
});

describe("cycle failure names the dependency that is down", async () => {
  const { classifyCycleFailure } = await import(
    "../../src/agent/passReporter.js"
  );
  it("tells the Mongo tunnel, the API, the gateway, and Ollama apart", () => {
    assert.equal(
      classifyCycleFailure("connect ECONNREFUSED 127.0.0.1:27017"),
      "mongo_unreachable",
    );
    assert.equal(
      classifyCycleFailure("connect ECONNREFUSED 127.0.0.1:3001"),
      "api_unreachable",
    );
    assert.equal(
      classifyCycleFailure("connect ECONNREFUSED 127.0.0.1:5055"),
      "ibkr_gateway_unreachable",
    );
    assert.equal(
      classifyCycleFailure("connect ECONNREFUSED 127.0.0.1:11434"),
      "ollama_unreachable",
    );
    assert.equal(classifyCycleFailure("fetch failed"), "ollama_unreachable");
    assert.equal(
      classifyCycleFailure("model_timeout: the local model gave no full answer in 480s"),
      "model_timeout"
    );
    assert.equal(classifyCycleFailure("This operation was aborted"), "aborted");
    assert.equal(classifyCycleFailure("terminated"), "connection_terminated");
    assert.equal(classifyCycleFailure("something terminated later"), null);
    assert.equal(
      classifyCycleFailure(
        "Server selection timed out after 30000 ms <monitor>",
      ),
      "mongo_timeout",
    );
  });
});

describe("no-case CALL_TOOL bootstrap", async () => {
  const { applyTraderTurn } = await import("../../src/agentLoop/traderTurn.js");
  const reply = () => ({
    text: JSON.stringify({
      gate_verification: "AU is open; fresh screen required",
      filing_and_debt_risk: "none",
      duel_verdict: "none",
      action: "CALL_TOOL",
    }),
    toolUseBlocks: [],
  });
  const machine = {
    step: "",
    tool: null,
    input: null,
    completedOperations: [],
  };

  const baseRun = (extra = {}) => ({
    pass: {},
    researchSeen: new Set(),
    stockScreens: [],
    iterations: 1,
    decisionRetries: 0,
    messages: [],
    ...extra,
  });

  it("screens once first (the research gate needs a ranked screen), then stops when nothing ranked", () => {
    const run = baseRun();
    const turn = reply();
    assert.deepEqual(applyTraderTurn(run, machine, turn).injection, {
      tool: "screen_stocks_heatmap",
      input: {},
    });
    assert.equal(turn.toolUseBlocks[0].name, "screen_stocks_heatmap");
    assert.equal(applyTraderTurn(run, machine, reply()).injection, null);
  });

  it("never leads with a partial (page-capped) screen", () => {
    const run = baseRun({
      bootstrapScreenInjected: true,
      stockScreens: [
        { key: "k", matched: 1, symbols: ["0AAA.LSE"], partial: true },
      ],
    });
    assert.equal(applyTraderTurn(run, machine, reply()).injection, null);
  });

  it("deep-dives the walk-cache names once each, after the model's own screens", () => {
    const run = baseRun({
      bootstrapScreenInjected: true,
      stockScreens: [{ key: "k", matched: 1, symbols: ["AAA.AU"] }],
      market: {
        screenCache: {
          at: 1,
          rows: [{ symbol: "BBB.AU" }, { symbol: "AAA.AU" }],
        },
      },
    });
    const first = reply();
    assert.deepEqual(applyTraderTurn(run, machine, first).injection, {
      tool: "get_company_deep_dive",
      input: { symbols: ["AAA.AU"] },
    });
    assert.equal(first.toolUseBlocks[0].name, "get_company_deep_dive");
    assert.deepEqual(applyTraderTurn(run, machine, reply()).injection.input, {
      symbols: ["BBB.AU"],
    });
    assert.equal(applyTraderTurn(run, machine, reply()).injection, null);
  });

  it("a deep dive on another name after the gate said 'Research X first' goes to X, once", () => {
    const run = baseRun({
      bootstrapScreenInjected: true,
      gateRedirect: "2881B.TW",
    });
    const ask = (sym) => ({
      ...reply(),
      toolUseBlocks: [
        {
          type: "tool_use",
          id: "t1",
          name: "get_company_deep_dive",
          input: { symbols: [sym] },
        },
      ],
    });
    const first = ask("WPR.AU");
    applyTraderTurn(run, machine, first);
    assert.deepEqual(first.toolUseBlocks[0].input, { symbols: ["2881B.TW"] });
    assert.equal(run.gateRedirect, null);
    run.gateRedirect = "2881B.TW";
    const again = ask("WBC.AU");
    applyTraderTurn(run, machine, again);
    assert.deepEqual(again.toolUseBlocks[0].input, { symbols: ["WBC.AU"] });
  });

  it("after 'No fresh screen has run yet', the model's next deep dive runs the screen instead", () => {
    const run = baseRun({
      bootstrapScreenInjected: true,
      gateTool: "screen_stocks_heatmap",
    });
    const asked = {
      ...reply(),
      toolUseBlocks: [
        {
          type: "tool_use",
          id: "t9",
          name: "get_company_deep_dive",
          input: { symbols: ["0267.HK"] },
        },
      ],
    };
    applyTraderTurn(run, machine, asked);
    assert.deepEqual(
      asked.toolUseBlocks.map((block) => [block.id, block.name]),
      [["t9", "screen_stocks_heatmap"]],
    );
    assert.equal(run.gateTool, null);
    run.gateTool = "screen_stocks_heatmap";
    const bare = reply();
    applyTraderTurn(run, machine, bare);
    assert.equal(bare.toolUseBlocks[0].name, "screen_stocks_heatmap");
    run.gateTool = "screen_stocks_heatmap";
    const third = reply();
    applyTraderTurn(run, machine, third);
    assert.notEqual(
      third.toolUseBlocks?.[0]?.name,
      "screen_stocks_heatmap",
      "capped at 2 in a row",
    );
  });

  it("a bare CALL_TOOL deep-dives the gate's redirect before the screen list", () => {
    const run = baseRun({
      bootstrapScreenInjected: true,
      gateRedirect: "2881B.TW",
      stockScreens: [{ key: "k", matched: 1, symbols: ["AAA.AU"] }],
    });
    assert.deepEqual(applyTraderTurn(run, machine, reply()).injection.input, {
      symbols: ["2881B.TW"],
    });
    assert.equal(run.gateRedirect, null);
  });

  it("a close decision with no open case is read as CALL_TOOL, not refused and retried", () => {
    const run = baseRun({ bootstrapScreenInjected: true, barRefusals: [] });
    const closeReply = {
      text: JSON.stringify({
        gate_verification: "DCF_CHECK FAIL",
        filing_and_debt_risk: "filings unreadable",
        duel_verdict: "net -1",
        action: "CLOSE_QUALIFIED",
      }),
      toolUseBlocks: [],
    };
    const turn = applyTraderTurn(
      run,
      { ...machine, nextSymbol: "TFG.JSE" },
      closeReply,
    );
    assert.equal(turn.retry, false);
    assert.equal(turn.decision.action, "CALL_TOOL");
    assert.deepEqual(turn.injection, {
      tool: "get_company_deep_dive",
      input: { symbols: ["TFG.JSE"] },
    });
    assert.equal(run.messages.length, 0);
  });

  it("after a case closed on a partial screen, deep-dives the store's next fresh name once", () => {
    const run = baseRun({
      bootstrapScreenInjected: true,
      stockScreens: [
        { key: "k", matched: 1, symbols: ["0AAA.LSE"], partial: true },
      ],
    });
    const withNext = { ...machine, nextSymbol: "BGR.DU" };
    assert.deepEqual(applyTraderTurn(run, withNext, reply()).injection, {
      tool: "get_company_deep_dive",
      input: { symbols: ["BGR.DU"] },
    });
    assert.equal(applyTraderTurn(run, withNext, reply()).injection, null);
  });

  it("advances to alternate built-in views after clearScreenDeliveries, and resets cleanly on window/venue roll", async () => {
    const {
      STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID,
      STOCK_HEATMAP_EX_US_BANKS_VIEW_ID,
      STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
    } = await import("@buydy/iso-business-types");
    const { clearScreenDeliveries } = await import("../../src/agentLoop/rollWindow.js");
    const { resetBootstrapState } = await import("../../src/agentLoop/bootstrapScreen.js");
    const run = baseRun({ pass: { delivered: new Set(["screen_stocks_heatmap:{}"]) } });
    assert.deepEqual(applyTraderTurn(run, machine, reply()).injection, {
      tool: "screen_stocks_heatmap",
      input: {},
    });
    clearScreenDeliveries(run);
    assert.deepEqual(applyTraderTurn(run, machine, reply()).injection, {
      tool: "screen_stocks_heatmap",
      input: { viewId: STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID },
    });
    clearScreenDeliveries(run);
    assert.deepEqual(applyTraderTurn(run, machine, reply()).injection, {
      tool: "screen_stocks_heatmap",
      input: { viewId: STOCK_HEATMAP_TOP_LOSERS_VIEW_ID },
    });
    clearScreenDeliveries(run);
    assert.deepEqual(applyTraderTurn(run, machine, reply()).injection, {
      tool: "screen_stocks_heatmap",
      input: { viewId: STOCK_HEATMAP_EX_US_BANKS_VIEW_ID },
    });
    clearScreenDeliveries(run);
    assert.equal(applyTraderTurn(run, machine, reply()).injection, null);

    resetBootstrapState(run);
    assert.deepEqual(applyTraderTurn(run, machine, reply()).injection, {
      tool: "screen_stocks_heatmap",
      input: {},
    });
  });
});
