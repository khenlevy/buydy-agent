import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runAgentLoop } from "../../src/runAgentLoop.js";
import { createMemoryResearchStore } from "../../src/research/researchStore.js";
import { MAX_OPEN_MARKET_BUYS_PER_DAY } from "../../src/decisions/screenOpenMarketBuys.js";

// A controllable clock, installed after imports so module-level `Date` checks still see the real class.
const RealDate = Date;
let clockMs = RealDate.parse("2026-11-22T08:00:00.000Z");
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [clockMs]));
  }

  static now() {
    return clockMs;
  }
};
const setClock = (iso) => {
  clockMs = RealDate.parse(iso);
};
const SUNDAY = "2026-11-22T08:00:00.000Z";
const WEDNESDAY_EU_US_OPEN = "2026-11-18T15:00:00.000Z";

function reply(blocks = [], text = "", extra = {}) {
  return {
    stopReason: blocks.length ? "tool_use" : "stop",
    text,
    content: [...(text ? [{ type: "text", text }] : []), ...blocks],
    toolUseBlocks: blocks,
    usage: { inputTokens: 10, outputTokens: 5 },
    truncated: false,
    ...extra,
  };
}
const use = (id, name, input = {}) => ({ type: "tool_use", id, name, input });

function scripted(steps, seen = []) {
  let i = 0;
  return async (args) => {
    seen.push(args);
    const step = steps[Math.min(i, steps.length - 1)];
    i += 1;
    return typeof step === "function" ? step(args, i) : structuredClone(step);
  };
}

function tool(name, impl, calls = []) {
  return {
    name,
    description: name,
    input_schema: { type: "object", properties: {} },
    execute: async (input) => {
      calls.push({ name, input });
      return impl(input);
    },
  };
}

const base = (extra = {}) => ({
  principal: { sub: "local-owner", role: "system-scheduler" },
  env: { AGENT_LLM_THINK: "false" },
  ...extra,
});

function lastUserText(messages) {
  const last = messages.filter((m) => m.role === "user").at(-1);
  return typeof last?.content === "string" ? last.content : JSON.stringify(last?.content);
}

const strongRow = (symbol) => ({
  symbol,
  type: "stock",
  dcfQuality: "HIGH",
  upsidePct: 1.4,
  cashQuality: {
    quality: "HIGH",
    cashRoe: 0.24,
    cfoToNetIncome: 1.8,
    fcfConversion: 1.3,
  },
  signs: {
    ValuationDCF_Upside: 1.4,
    CashROECurrent: 0.24,
    CfoToNetIncomeCurrent: 1.8,
    FCFConversionCurrent: 1.3,
  },
});

describe("runAgentLoop input contract", () => {
  it("requires a user message and a configured LLM", async () => {
    await assert.rejects(runAgentLoop({ userMessage: "  ", tools: [] }), /userMessage is required/);
    await assert.rejects(
      runAgentLoop({ userMessage: "hi", tools: [], env: {} }),
      (error) => error.statusCode === 503 && /Agent LLM is not configured/.test(error.message)
    );
  });

  it("treats a reply without toolUseBlocks as a text answer instead of crashing", async () => {
    setClock(SUNDAY);
    const result = await runAgentLoop({
      ...base(),
      userMessage: "go",
      tools: [],
      completeMessages: async () => ({
        stopReason: "stop",
        text: "plain answer",
        content: [{ type: "text", text: "plain answer" }],
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    });
    assert.equal(result.answer, "plain answer");
    assert.equal(result.stopReason, "stop");
  });
});

describe("runAgentLoop tool dispatch", () => {
  it("dedupes a repeated screen, reports unknown tools, and blocks a call that already failed", async () => {
    setClock(SUNDAY);
    const calls = [];
    const result = await runAgentLoop({
      ...base(),
      userMessage: "Find a stock.",
      maxIterations: 8,
      tools: [
        tool(
          "screen_stocks_heatmap",
          () => ({
            matchedCountAfterFilter: 2,
            rankOrder: [{ symbol: "A.US" }],
          }),
          calls
        ),
        tool(
          "get_exchange_session",
          () => {
            throw new Error("bad args");
          },
          calls
        ),
      ],
      completeMessages: scripted([
        reply([use("1", "screen_stocks_heatmap", { viewId: "v" })]),
        reply([use("2", "screen_stocks_heatmap", { viewId: "v" })]),
        reply([use("3", "nope_tool", { a: 1 })]),
        reply([use("4", "get_exchange_session", { symbols: ["A.US"] })]),
        reply([use("5", "get_exchange_session", { symbols: ["A.US"] })]),
        reply([], "Done."),
      ]),
    });
    assert.deepEqual(
      calls.map((c) => c.name),
      ["screen_stocks_heatmap", "get_exchange_session"]
    );
    const traces = result.toolCalls;
    assert.equal(traces[0].listedSymbols[0], "A.US");
    assert.equal(traces[1].matchedCount, 2);
    assert.equal(traces[1].ok, true);
    assert.equal(traces[2].error, "unknown_tool");
    assert.equal(traces[3].error, "bad args");
    assert.equal(traces[4].action, "blocked");
    assert.equal(traces[4].summary, "Already failed this pass");
    assert.equal(result.answer, "Done.");
  });

  it("refuses an order until the account and the session were read", async () => {
    setClock(SUNDAY);
    const calls = [];
    const result = await runAgentLoop({
      ...base(),
      userMessage: "Buy it.",
      maxIterations: 8,
      tools: [
        tool("get_broker_account_and_positions", () => ({ cash: 1 }), calls),
        tool("get_exchange_session", () => ({ open: true }), calls),
        tool(
          "place_limit_order",
          () => ({ orderId: "o1", reasons: ["a"], risk: { allowed: true } }),
          calls
        ),
      ],
      completeMessages: scripted([
        reply([use("0", "place_limit_order", { buydySymbol: "A.US" })]),
        reply([use("1", "get_broker_account_and_positions", {})]),
        reply([use("2", "place_limit_order", { symbol: "A.US" })]),
        reply([use("3", "get_exchange_session", {})]),
        reply([use("4", "place_limit_order", { buydySymbol: "A.US", quantity: 1 })]),
        reply([], "end"),
      ]),
    });
    const summaries = result.toolCalls.map((t) => [t.name, t.ok, t.summary ?? null]);
    assert.deepEqual(summaries[0], [
      "place_limit_order",
      false,
      "Call get_broker_account_and_positions before an order.",
    ]);
    assert.deepEqual(summaries[2], [
      "place_limit_order",
      false,
      "Call get_exchange_session for the symbol before an order.",
    ]);
    assert.equal(result.toolCalls[4].ok, true);
    assert.deepEqual(result.toolCalls[4].resultSummary, {
      status: true,
      ibkrOrderId: "o1",
      notionalUsd: null,
      reasons: ["a"],
    });
    assert.equal(calls.filter((c) => c.name === "place_limit_order").length, 1);
  });

  it("asks another question after a stock screen with zero matches", async () => {
    setClock(SUNDAY);
    const result = await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxIterations: 4,
      tools: [
        tool("screen_stocks_heatmap", () => ({
          matchedCountAfterFilter: 0,
          companies: [],
        })),
        tool("preview_limit_order", () => ({})),
      ],
      completeMessages: scripted([
        reply([use("1", "screen_stocks_heatmap", { filters: [] })]),
        reply([use("2", "preview_limit_order", { buydySymbol: "A.US" })]),
        reply([], "end"),
      ]),
    });
    assert.equal(result.toolCalls[1].error, "ask_another_question");
    assert.match(result.toolCalls[1].summary, /returned 0 companies/);
  });
});

describe("runAgentLoop stops and quotas", () => {
  it("stops on the tool-call and token quotas outside untilStop", async () => {
    setClock(SUNDAY);
    const tools = [tool("get_exchange_session", () => ({}))];
    const byCalls = await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxToolCallsPerRun: 1,
      tools,
      completeMessages: scripted([
        reply([use("1", "get_exchange_session", {}), use("2", "get_exchange_session", { a: 1 })]),
      ]),
    });
    assert.equal(byCalls.stopReason, "quota_tool_calls_exceeded");
    assert.match(byCalls.answer, /^Stopped: tool call quota \(1\) reached for user /);
    const byTokens = await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxTokensPerRun: 10,
      tools,
      completeMessages: scripted([
        reply([use("1", "get_exchange_session", {})], "", {
          usage: { inputTokens: 500_000, outputTokens: 1 },
        }),
      ]),
    });
    assert.equal(byTokens.stopReason, "quota_tokens_exceeded");
  });

  it("retries a bad tool call once, then stops the pass on the second", async () => {
    setClock(SUNDAY);
    let n = 0;
    const result = await runAgentLoop({
      ...base(),
      userMessage: "go",
      tools: [],
      completeMessages: async () => {
        n += 1;
        throw new Error(`XML syntax error ${n}`);
      },
    });
    assert.equal(result.stopReason, "bad_tool_call");
    assert.equal(n, 4);
  });

  it("rethrows an unclassified model error and reports it to onLlm", async () => {
    setClock(SUNDAY);
    const phases = [];
    await assert.rejects(
      runAgentLoop({
        ...base(),
        userMessage: "go",
        tools: [],
        onLlm: (e) => phases.push(e.phase),
        completeMessages: async () => {
          throw new Error("model exploded");
        },
      }),
      /model exploded/
    );
    assert.deepEqual(phases, ["start", "error"]);
  });

  it("keeps the open case when stopped during a model call", async () => {
    setClock(SUNDAY);
    const controller = new AbortController();
    const result = await runAgentLoop({
      ...base(),
      userMessage: "go",
      tools: [],
      signal: controller.signal,
      completeMessages: async () => {
        controller.abort();
        throw new Error("aborted");
      },
    });
    assert.equal(result.stopReason, "agent_stopped");
    assert.equal(result.answer, "The agent was stopped. The open case stays open.");
  });

  it("retries a tool once after the data tunnel is restored and stops when it stays down", async () => {
    setClock(SUNDAY);
    let reconnects = 0;
    const result = await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxIterations: 6,
      reconnectDataPath: async () => {
        reconnects += 1;
        return reconnects === 1
          ? { mongoTunnel: { listening: true }, apiTunnel: { listening: true } }
          : {};
      },
      tools: [
        tool("get_company_deep_dive", () => {
          throw new Error("fetch failed 127.0.0.1:3001");
        }),
      ],
      completeMessages: scripted([
        reply([use("1", "get_company_deep_dive", { symbols: ["A.US"] })]),
        reply([use("2", "get_company_deep_dive", { symbols: ["A.US"] })]),
      ]),
    });
    assert.equal(reconnects, 2);
    assert.equal(result.stopReason, "data_path_down");
    assert.equal(result.toolCalls.length, 2);
    assert.notEqual(result.toolCalls[1].action, "blocked");
  });

  it("names the last failures when the step limit is reached", async () => {
    setClock(SUNDAY);
    const result = await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxIterations: 2,
      tools: [
        tool("get_exchange_session", () => {
          throw new Error("nope");
        }),
      ],
      completeMessages: scripted([
        reply([use("1", "get_exchange_session", { a: 1 })]),
        reply([use("2", "get_exchange_session", { a: 2 })]),
      ]),
    });
    assert.equal(result.stopReason, "max_iterations");
    assert.equal(
      result.answer,
      "Step limit reached. No case was open. Last failures: get_exchange_session: nope; get_exchange_session: nope."
    );
  });

  it("rolls the window under untilStop and continues with a fresh prompt", async () => {
    setClock(SUNDAY);
    const controller = new AbortController();
    const seen = [];
    const phases = [];
    let n = 0;
    const result = await runAgentLoop({
      ...base(),
      userMessage: "go",
      untilStop: true,
      maxIterations: 1,
      signal: controller.signal,
      onLlm: (e) => phases.push(e.phase === "continue" ? `continue:${e.stopReason}` : e.phase),
      tools: [tool("get_exchange_session", () => ({}))],
      completeMessages: scripted(
        [
          () => {
            n += 1;
            if (n >= 2) controller.abort();
            return reply([use(`u${n}`, "get_exchange_session", { n })]);
          },
        ],
        seen
      ),
    });
    assert.equal(result.stopReason, "agent_stopped");
    assert.ok(phases.includes("continue:step_window"));
    assert.equal(
      lastUserText(seen[1].messages),
      "The run is still open. Screen live open markets first and research the top open candidate."
    );
  });
});

describe("runAgentLoop trader machine", () => {
  const CLOSE_Q =
    '{"catalystAndFilingCheck":"fund label buyback","cashAndBalanceSheetCheck":"filings read","duelAndJournalCheck":"stock duel withheld","tradePlan":{"stopPrice":90,"targetPrice":120,"thesisTag":"buyback"},"decision":"CLOSE_QUALIFIED"}';

  async function fundCase(label) {
    const store = createMemoryResearchStore();
    const claimed = await store.claimSymbol("PKW.US", new Date());
    await store.saveCase({
      ...claimed.case,
      findings: {
        etf: { status: "OBSERVED", label },
        filingNumbers: { status: "OBSERVED" },
      },
      completedOperations: ["filing_review"],
    });
    return store;
  }

  it("refuses CLOSE_QUALIFIED when the buy bar does not clear and records the refusal", async () => {
    setClock(SUNDAY);
    // An unlabeled fund misses the bar on an absent reading, so the close still goes to the model.
    const store = await fundCase(null);
    const seen = [];
    const result = await runAgentLoop({
      ...base(),
      userMessage: "Close it.",
      traderMachine: true,
      maxIterations: 2,
      researchStore: store,
      tools: [tool("close_research_case", (input) => ({ closed: true, ...input }))],
      completeMessages: scripted([reply([], CLOSE_Q), reply([], "x")], seen),
    });
    assert.equal(seen[0].tools.length, 0);
    assert.equal(
      lastUserText(seen[1].messages),
      "CLOSE_QUALIFIED refused. The buy bar does not clear. The case stays open."
    );
    assert.equal(result.barRefusals.length, 1);
    assert.equal(result.barRefusals[0].symbol, "PKW.US");
  });

  it("turns an accepted close into a close_research_case call", async () => {
    setClock(SUNDAY);
    const store = await fundCase("buyback");
    const calls = [];
    await runAgentLoop({
      ...base(),
      userMessage: "Close it.",
      traderMachine: true,
      maxIterations: 1,
      researchStore: store,
      tools: [tool("close_research_case", (input) => ({ closed: true, ...input }), calls)],
      completeMessages: scripted([reply([], CLOSE_Q)]),
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].input.outcome, "QUALIFIED");
    assert.equal(calls[0].input.symbol, "PKW.US");
  });

  it("closes a stored buy-bar failure as REJECTED without a model call", async () => {
    setClock(SUNDAY);
    const store = await fundCase("growth");
    const calls = [];
    const seen = [];
    await runAgentLoop({
      ...base(),
      userMessage: "Close it.",
      traderMachine: true,
      maxIterations: 1,
      researchStore: store,
      tools: [tool("close_research_case", (input) => ({ closed: true, ...input }), calls)],
      completeMessages: scripted([reply([], CLOSE_Q)], seen),
    });
    assert.equal(seen.length, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].input.outcome, "REJECTED");
    assert.match(
      calls[0].input.reason,
      /^PKW\.US fails the buy bar on stored readings: fund label is growth/
    );
  });

  it("runs the step's research tool without a model call before the close", async () => {
    setClock(SUNDAY);
    const store = createMemoryResearchStore();
    const claimed = await store.claimSymbol("PKW.US", new Date());
    await store.saveCase({
      ...claimed.case,
      findings: { etf: { status: "OBSERVED", label: "buyback" } },
      completedOperations: [],
    });
    const calls = [];
    const seen = [];
    await runAgentLoop({
      ...base(),
      userMessage: "Research it.",
      traderMachine: true,
      maxIterations: 2,
      researchStore: store,
      tools: [
        tool(
          "get_company_disclosures",
          async () => {
            const open = await store.getOpenCase();
            await store.saveCase({
              ...open,
              findings: { ...open.findings, filingNumbers: { status: "OBSERVED" } },
              completedOperations: ["filing_review"],
            });
            return { items: [] };
          },
          calls
        ),
        tool("close_research_case", (input) => ({ closed: true, ...input }), calls),
      ],
      completeMessages: scripted([reply([], CLOSE_Q)], seen),
    });
    assert.deepEqual(
      calls.map((c) => c.name),
      ["get_company_disclosures", "close_research_case"]
    );
    // One model call, for the close; the filings step ran without one.
    assert.equal(seen.length, 1);
    assert.equal(seen[0].messages.at(-2).content[0].name, "get_company_disclosures");
  });

  it("attaches synthesized close_research_case tool_use onto the assistant turn for subsequent model calls", async () => {
    setClock(SUNDAY);
    const store = await fundCase("buyback");
    const seen = [];
    await runAgentLoop({
      // The old loop: the transcript is kept across cases.
      ...base({ env: { AGENT_LLM_THINK: "false", AGENT_LEAN_LOOP: "false" } }),
      userMessage: "Close it.",
      traderMachine: true,
      runUntilStop: true,
      maxIterations: 2,
      researchStore: store,
      tools: [
        tool("close_research_case", async (input) => {
          const open = await store.getOpenCase();
          if (open) await store.saveCase({ ...open, status: "CLOSED", outcome: input.outcome });
          return { closed: true, ...input };
        }),
        tool("screen_stocks_heatmap", () => ({ symbols: [] })),
      ],
      completeMessages: scripted([reply([], CLOSE_Q), reply([], "done")], seen),
    });
    const assistantTurn = seen[1].messages.find((m) => m.role === "assistant");
    assert.ok(Array.isArray(assistantTurn?.content));
    assert.equal(
      assistantTurn.content.some((b) => b.type === "tool_use" && b.name === "close_research_case"),
      true
    );
  });

  it("consumes preparedSymbol once so a blocked preopen symbol advances to screen_stocks_heatmap instead of looping", async () => {
    setClock(SUNDAY);
    const ac = new AbortController();
    const store = createMemoryResearchStore();
    const calls = [];
    const callToolReply = JSON.stringify({
      gate_verification: "x",
      filing_and_debt_risk: "y",
      duel_verdict: "z",
      action: "CALL_TOOL",
    });
    let turns = 0;
    await runAgentLoop({
      ...base(),
      signal: ac.signal,
      userMessage: "go",
      traderMachine: true,
      preparedSymbol: "ARB.AU",
      boardSymbols: ["ARB.AU"],
      untilStop: true,
      maxIterations: 3,
      researchStore: store,
      tools: [
        tool("get_company_deep_dive", () => ({ items: [] }), calls),
        tool(
          "screen_stocks_heatmap",
          () => {
            ac.abort();
            return { symbols: ["SHL.AU"] };
          },
          calls
        ),
      ],
      completeMessages: async () => {
        turns += 1;
        if (turns > 3) ac.abort();
        return reply([], callToolReply);
      },
    });
    assert.deepEqual(
      calls.map((c) => c.name),
      ["screen_stocks_heatmap"]
    );
  });

  it("rotates to the next bootstrap view instead of stalling on closed walk-cache symbols", async () => {
    setClock(WEDNESDAY_EU_US_OPEN);
    const store = createMemoryResearchStore();
    const now = new Date(WEDNESDAY_EU_US_OPEN);
    const until = new Date(now.getTime() + 86_400_000).toISOString();
    for (const sym of ["AAPL.US", "MSFT.US"]) {
      const claimed = await store.claimSymbol(sym, now);
      await store.closeCase({
        ...claimed.case,
        status: "DEFERRED",
        closedAt: now.toISOString(),
        nextEligibleAt: until,
        reason: "already closed",
      });
    }
    const calls = [];
    const callToolReply = JSON.stringify({
      gate_verification: "x",
      filing_and_debt_risk: "y",
      duel_verdict: "z",
      action: "CALL_TOOL",
    });
    const ac = new AbortController();
    await runAgentLoop({
      ...base(),
      signal: ac.signal,
      userMessage: "go",
      traderMachine: true,
      untilStop: true,
      maxIterations: 4,
      researchStore: store,
      readOpenMarketBuyRows: async () => [{ symbol: "AAPL.US" }, { symbol: "MSFT.US" }],
      tools: [
        tool("get_company_deep_dive", () => ({ items: [] }), calls),
        tool(
          "screen_stocks_heatmap",
          (input) => {
            if (input?.viewId) ac.abort();
            return { companies: [{ symbol: "AAPL.US" }] };
          },
          calls
        ),
      ],
      completeMessages: async () => reply([], callToolReply),
    });
    assert.deepEqual(
      calls.map((c) => [c.name, c.input]),
      [
        ["screen_stocks_heatmap", {}],
        ["screen_stocks_heatmap", { viewId: "__system:stock-heatmap-defiant-losers__" }],
      ]
    );
  });
});

describe("runAgentLoop open-market settle", () => {
  it("sells broken holdings, skips held and working names, and buys only bank seats", async () => {
    setClock(WEDNESDAY_EU_US_OPEN);
    const events = [];
    let day = { day: null, buys: [] };
    let placeCalls = 0;
    await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxIterations: 1,
      tools: [],
      completeMessages: scripted([reply([], "done")]),
      readPositions: async () => [
        { symbol: "SAP.XETRA", quantity: 10 },
        { symbol: "AAPL.US", quantity: 5 },
      ],
      checkOpenMarketHolding: async (pos) =>
        pos.symbol === "SAP.XETRA" ? { action: "SELL", placed: true, symbol: pos.symbol } : null,
      onOpenMarketSell: async (row) => events.push({ sell: row }),
      readWorkingOrders: async () => [{ symbol: "MC.PA", side: "BUY" }],
      readBoard: () => [strongRow("SIE.XETRA"), strongRow("MC.PA"), strongRow("MSFT.US")],
      // A screen row has not beaten a seat: it is a research lead, never a buy.
      readOpenMarketBuyRows: async (args) => {
        events.push({
          rowsFor: { held: args.heldSymbols, working: args.workingSymbols },
        });
        return [strongRow("BNP.PA")];
      },
      readOpenMarketBuyDayState: () => day,
      writeOpenMarketBuyDayState: (state) => {
        day = state;
      },
      placeOpenMarketBuy: async (row) => {
        placeCalls += 1;
        if (placeCalls === 1)
          return {
            symbol: row.symbol,
            placed: false,
            reason: "trade_plan_unavailable",
          };
        return { symbol: row.symbol, placed: true, fill: { status: "Filled" } };
      },
      onOpenMarketBuy: async (row) => events.push({ buy: row }),
    });
    assert.deepEqual(events[0].sell, {
      action: "SELL",
      placed: true,
      symbol: "SAP.XETRA",
      reason: "thesis_broken",
      thesis: "SELL SAP.XETRA: thesis_broken.",
    });
    assert.deepEqual(events[1].rowsFor, {
      held: ["AAPL.US"],
      working: ["MC.PA"],
    });
    assert.equal(events[2].buy.reason, "open_market_check");
    assert.deepEqual(events[2].buy.due, ["SIE.XETRA", "MSFT.US"]);
    assert.deepEqual(
      events.slice(3).map((e) => [e.buy.symbol, e.buy.placed]),
      [
        ["SIE.XETRA", false],
        ["MSFT.US", true],
      ]
    );
    assert.deepEqual(
      day.buys.map((b) => [b.symbol, b.exchange]),
      [["MSFT.US", "US"]]
    );
  });

  it("stops buying on a broker halt reason and on a rate-limit error", async () => {
    setClock(WEDNESDAY_EU_US_OPEN);
    for (const place of [
      async (row) => ({
        symbol: row.symbol,
        placed: false,
        reason: "placement_disabled",
      }),
      async () => {
        throw Object.assign(new Error("rate"), { statusCode: 429 });
      },
    ]) {
      const tried = [];
      const audits = [];
      await runAgentLoop({
        ...base(),
        userMessage: "go",
        maxIterations: 2,
        tools: [],
        completeMessages: scripted([reply([], "done")]),
        readBoard: () => [strongRow("SIE.XETRA"), strongRow("BNP.PA")],
        placeOpenMarketBuy: async (row) => {
          tried.push(row.symbol);
          return place(row);
        },
        onOpenMarketBuy: async (row) => audits.push(row),
      });
      assert.deepEqual(tried, ["BNP.PA"]);
      assert.ok(["placement_disabled", "buy_check_failed"].includes(audits.at(-1).reason));
    }
  });

  it("reports the daily buy cap once and places nothing", async () => {
    setClock(WEDNESDAY_EU_US_OPEN);
    const audits = [];
    let placed = 0;
    await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxIterations: 1,
      tools: [],
      completeMessages: scripted([reply([], "done")]),
      openMarketBuyDayState: {
        day: "2026-11-18",
        buys: Array.from({ length: MAX_OPEN_MARKET_BUYS_PER_DAY }, (_, i) => ({
          symbol: `S${i}.US`,
          exchange: `X${i}`,
        })),
      },
      placeOpenMarketBuy: async () => {
        placed += 1;
        return { placed: false };
      },
      onOpenMarketBuy: async (row) => audits.push(row),
    });
    assert.equal(placed, 0);
    assert.deepEqual(audits, [
      {
        symbol: null,
        placed: false,
        reason: "daily_buy_cap",
        waiting: [],
        due: [],
        buysToday: MAX_OPEN_MARKET_BUYS_PER_DAY,
      },
    ]);
  });

  it("pauses the wide walk for a market at its open", async () => {
    setClock("2026-11-18T14:29:00.000Z");
    const seen = [];
    await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxIterations: 1,
      tools: [],
      completeMessages: scripted([reply([], "a")], seen),
      prepareOpenMarketShortlist: async () => [
        {
          exchange: "US",
          opensAt: "2026-11-18T14:30:00.000Z",
          symbols: ["MSFT.US"],
        },
      ],
    });
    assert.equal(
      lastUserText(seen[0].messages),
      "PAUSE the wide walk. US is at its open. Preset only, no full scan: MSFT.US. Research these names, then resume the continuous wide walk."
    );
  });

  it("tells the model when a venue opens during the pass", async () => {
    setClock("2026-11-18T14:29:00.000Z");
    const seen = [];
    await runAgentLoop({
      ...base(),
      userMessage: "go",
      maxIterations: 2,
      tools: [tool("get_exchange_session", () => ({}))],
      completeMessages: scripted(
        [
          () => {
            setClock("2026-11-18T14:45:00.000Z");
            return reply([use("g", "get_exchange_session", {})]);
          },
          reply([], "b"),
        ],
        seen
      ),
    });
    assert.match(
      lastUserText(seen[1].messages),
      /^MX, TO, US just opened\. Call screen_stocks_heatmap now/
    );
  });
});
