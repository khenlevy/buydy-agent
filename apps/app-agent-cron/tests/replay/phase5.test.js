import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stratifiedTriage } from "@buydy/se-agent-gateway";
import {
  beginResearchPass,
  buildDuelSummary,
  clearsBuyQualityBar,
  computePortfolioBudget,
  evaluateBookCheck,
  evaluateConcentration,
  evaluateHoldingHealth,
  formatCaseReceipt,
  formatResearchPass,
  openMarketBuyDayKey,
  parseTraderDecision,
  runAgentLoop,
  selectOpenMarketBuysDue,
} from "@buydy/se-agent";
import { admittedStock, createReplayStore, scriptedModel, stubBroker } from "./harness.js";

const SUNDAY_MS = Date.parse("2026-11-22T08:00:00.000Z");
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [SUNDAY_MS]));
  }

  static now() {
    return SUNDAY_MS;
  }
};
const SUNDAY = new Date(SUNDAY_MS);

function companyFromRow(row) {
  return {
    symbol: row.symbol,
    sector: row.sector,
    industry: row.industry,
    metrics: row.raw,
    percentiles: row.percentiles,
    models: {
      dcf: {
        quality: "HIGH",
        upsidePct: row.upsidePct,
        sourceAsOf: "2026-11-21T12:00:00.000Z",
      },
    },
  };
}

function tool(name, input) {
  return [{ type: "tool_use", id: `${name}-1`, name, input }];
}

describe("replay harness", () => {
  it("interleaves a crashed tech tape with an industrials loser and scores the duel", async () => {
    const loser = admittedStock(
      "GE.US",
      "Industrials",
      "Machinery",
      { PriceChange6M: -0.45, FCFYieldCurrent: 0.09, LoserDislocationScore: 0.95 },
      { industry: { NetDebtToEBITDACurrent: 0.85, FCFYieldCurrent: 0.8 } }
    );
    const rows = [
      loser,
      admittedStock("HON.US", "Industrials", "Machinery", { LoserDislocationScore: 0.4 }),
      admittedStock("AAPL.US", "Technology", "Software", { LoserDislocationScore: 0.8, PriceChange6M: -0.3 }),
      admittedStock("MSFT.US", "Technology", "Software", { LoserDislocationScore: 0.3, PriceChange6M: -0.2 }),
    ];
    const triage = stratifiedTriage({ rows, holdings: [], equityUsd: 100_000 });
    assert.deepEqual(triage.symbols.slice(0, 4), ["GE.US", "AAPL.US", "HON.US", "MSFT.US"]);

    const { store } = createReplayStore();
    let reads = 0;
    const broker = stubBroker();
    const model = scriptedModel([
      { toolUseBlocks: tool("get_company_deep_dive", { symbols: ["GE.US"] }) },
      { text: "Read." },
    ]);
    await runAgentLoop({
      userMessage: "Research the open batch.",
      traderMachine: true,
      // The scripted model picks every tool here: the old loop, without code-run steps.
      env: { ...process.env, AGENT_LEAN_LOOP: "false" },
      untilStop: false,
      maxIterations: 2,
      completeMessages: model.completeMessages,
      researchStore: store,
      tools: [
        {
          name: "get_company_deep_dive",
          description: "Read one company",
          input_schema: { type: "object" },
          execute: async () => {
            reads += 1;
            return { companies: [companyFromRow(loser)] };
          },
        },
      ],
    });
    assert.equal(reads, 1);
    assert.throws(() => broker.placeOrder(), /live order refused/);
    const open = await store.getOpenCase();
    const receipt = formatCaseReceipt(open);
    assert.match(receipt, /PriceChange6M: -0\.45 \|/);
    assert.match(receipt, /FCFYieldCurrent: 0\.09 \|/);
    assert.match(receipt, /NetDebtToEBITDACurrent: [^|]*\| 0\.85 \|/);

    const even = buildDuelSummary(
      { symbol: "GE.US", industry: "Machinery", signs: { "industry:ValuationDCF_Upside": 0.64 } },
      { symbol: "HON.US", industry: "Machinery", signs: { "industry:ValuationDCF_Upside": 0.5 } }
    );
    assert.equal(even.metricBreakdown[0].level, "industry");
    assert.equal(even.metricBreakdown[0].result, "EVEN_ROUND");
    const win = buildDuelSummary(
      { symbol: "GE.US", industry: "Machinery", signs: { "industry:ValuationDCF_Upside": 0.65 } },
      { symbol: "HON.US", industry: "Machinery", signs: { "industry:ValuationDCF_Upside": 0.5 } }
    );
    assert.equal(win.metricBreakdown[0].result, "win");
    assert.equal(win.wins, 1);
    assert.equal(win.netScore, 0);
    assert.equal(win.displacement, "INSUFFICIENT_SHARED_ROUNDS");
  });

  it("qualifies a buyback fund and rejects any other label", async () => {
    assert.equal(clearsBuyQualityBar({ type: "etf", etfLabel: "buyback" }), true);
    assert.equal(clearsBuyQualityBar({ type: "etf", etfLabel: "growth" }), false);
    const decision = parseTraderDecision(
      '{"catalystAndFilingCheck":"fund label buyback","cashAndBalanceSheetCheck":"filings read","duelAndJournalCheck":"stock duel withheld","tradePlan":{"stopPrice":90,"targetPrice":120,"thesisTag":"buyback"},"decision":"CLOSE_QUALIFIED"}'
    );
    assert.equal(decision.outcome, "QUALIFIED");

    const { store } = createReplayStore();
    const claimed = await store.claimSymbol("PKW.US", SUNDAY);
    await store.saveCase({
      ...claimed.case,
      findings: {
        etf: { status: "OBSERVED", label: "buyback" },
        filingNumbers: { status: "OBSERVED" },
      },
      completedOperations: ["filing_review"],
    });
    const broker = stubBroker();
    let closed = null;
    const model = scriptedModel([
      {
        text: '{"catalystAndFilingCheck":"fund label buyback","cashAndBalanceSheetCheck":"filings read","duelAndJournalCheck":"stock duel withheld","tradePlan":{"stopPrice":90,"targetPrice":120,"thesisTag":"buyback"},"decision":"CLOSE_QUALIFIED"}',
      },
    ]);
    await runAgentLoop({
      userMessage: "Close the fund.",
      traderMachine: true,
      untilStop: false,
      maxIterations: 2,
      completeMessages: model.completeMessages,
      researchStore: store,
      marketOpen: false,
      tools: [
        {
          name: "close_research_case",
          description: "Close",
          input_schema: { type: "object" },
          execute: async (input) => {
            closed = input;
            await store.closeCase({ ...claimed.case, status: input.outcome, symbol: "PKW.US" });
            return { closed: true, symbol: "PKW.US", outcome: input.outcome };
          },
        },
      ],
    });
    assert.equal(closed.outcome, "QUALIFIED");
    assert.throws(() => broker.placeOrder(), /live order refused/);
  });

  it("rebuilds the case after the step budget and does not repeat a stored read", async () => {
    const { store, db } = createReplayStore();
    const abort = new AbortController();
    let reads = 0;
    const company = companyFromRow(
      admittedStock("GE.US", "Industrials", "Machinery", { PriceChange6M: -0.45 })
    );
    const model = scriptedModel([
      { toolUseBlocks: tool("get_company_deep_dive", { symbols: ["GE.US"] }) },
      { text: "Still reading." },
    ]);
    const wrapped = async (input) => {
      const reply = await model.completeMessages(input);
      const blob = JSON.stringify(input.messages || []);
      if (blob.includes("Continue the open case")) abort.abort();
      return reply;
    };
    await runAgentLoop({
      userMessage: "Research GE.US.",
      traderMachine: true,
      // The scripted model picks every tool here: the old loop, without code-run steps.
      env: { ...process.env, AGENT_LEAN_LOOP: "false" },
      untilStop: true,
      maxIterations: 2,
      signal: abort.signal,
      completeMessages: wrapped,
      researchStore: store,
      tools: [
        {
          name: "get_company_deep_dive",
          description: "Read one company",
          input_schema: { type: "object" },
          execute: async () => {
            reads += 1;
            return { companies: [company] };
          },
        },
      ],
    });
    const rebuilt = model.seen.find((messages) =>
      JSON.stringify(messages).includes("Continue the open case")
    );
    assert.ok(rebuilt);
    assert.equal(JSON.stringify(rebuilt).includes("tool_result"), false);
    assert.match(JSON.stringify(rebuilt), /GE\.US/);

    const begun = await beginResearchPass(store, SUNDAY, false);
    const pass = formatResearchPass(begun, [], SUNDAY);
    assert.equal(begun.resume, true);
    assert.match(pass.text, /Resume this pass\. Do not repeat the last saved tool\./);
    assert.ok(db.documents("agent_research_evidence").some((row) => row.tool === "get_company_deep_dive"));

    const again = scriptedModel([
      { toolUseBlocks: tool("get_company_deep_dive", { symbols: ["GE.US"] }) },
    ]);
    const traces = [];
    await runAgentLoop({
      userMessage: "Read GE.US again.",
      traderMachine: false,
      untilStop: false,
      maxIterations: 1,
      completeMessages: again.completeMessages,
      researchStore: store,
      onTool: (trace) => traces.push(trace),
      tools: [
        {
          name: "get_company_deep_dive",
          description: "Read one company",
          input_schema: { type: "object" },
          execute: async () => {
            reads += 1;
            return { companies: [company] };
          },
        },
      ],
    });
    assert.equal(reads, 1);
    assert.equal(traces[0].action, "saved");
  });

  it("sizes a 5% buy and records refusals without stopping the next step", async () => {
    const broker = stubBroker();
    const open = computePortfolioBudget({
      account: { netLiquidationUsd: 100_000, cash: 100_000 },
    });
    assert.equal(open.nextTradeCapUsd, 5_000);
    assert.equal(open.blockReason, null);

    const held = evaluateBookCheck({
      candidateSymbol: "GE.US",
      candidateIsin: "US3696043013",
      positions: [{ symbol: "GE.US", quantity: 10 }],
    });
    assert.ok(held.reasons.includes("already_held"));

    const floored = computePortfolioBudget({
      account: { netLiquidationUsd: 100_000, cash: 25_000 },
      positions: [{ symbol: "HON.US", quantity: 1, marketValueUsd: 75_000, currency: "USD" }],
    });
    assert.equal(floored.blockReason, "reserved_cash_exceeded");

    const now = new Date("2026-11-18T16:00:00.000Z");
    const day = openMarketBuyDayKey(now);
    const secondOnExchange = selectOpenMarketBuysDue(
      [
        { symbol: "AAPL.US", session: { exchange: "US", known: true, isOpen: true } },
        { symbol: "MSFT.US", session: { exchange: "US", known: true, isOpen: true } },
      ],
      { day, buys: [{ symbol: "IBM.US", exchange: "US" }] },
      { now }
    );
    assert.equal(
      secondOnExchange.some((row) => row.symbol === "AAPL.US" || row.symbol === "MSFT.US"),
      false
    );
    const fullDay = selectOpenMarketBuysDue(
      [{ symbol: "AAPL.US", session: { exchange: "US", known: true, isOpen: true } }],
      {
        day,
        buys: Array.from({ length: 8 }, (_, index) => ({
          symbol: `N${index}.US`,
          exchange: "US",
        })),
      },
      { now }
    );
    assert.deepEqual(fullDay, []);

    const crowded = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: "Industrials",
      candidateCountry: "US",
      holdings: [
        { mapped: true, sector: "Industrials", country: "US", marketValue: 1_000 },
        { mapped: true, sector: "Industrials", country: "US", marketValue: 1_000 },
        { mapped: true, sector: "Industrials", country: "US", marketValue: 1_000 },
      ],
    });
    assert.ok(crowded.reasons.includes("sector_concentration"));
    const heavy = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: "Industrials",
      candidateCountry: "US",
      holdings: [{ mapped: true, sector: "Industrials", country: "US", marketValue: 16_000 }],
    });
    assert.ok(heavy.reasons.includes("sector_concentration"));

    const model = scriptedModel([
      { toolUseBlocks: tool("note_refusal", { reason: "already_held" }) },
      { text: "Next step." },
    ]);
    const result = await runAgentLoop({
      userMessage: "Check the buy.",
      traderMachine: false,
      untilStop: false,
      maxIterations: 3,
      completeMessages: model.completeMessages,
      tools: [
        {
          name: "note_refusal",
          description: "Record a refusal",
          input_schema: { type: "object" },
          execute: async (input) => input,
        },
      ],
    });
    assert.equal(model.seen.length >= 2, true);
    assert.match(result.answer || "", /Next step/);
    assert.throws(() => broker.placeOrder(), /live order refused/);
  });

  it("holds a small upside slip and sells on cash, stop, or target", () => {
    const base = {
      position: { symbol: "GE.US", quantity: 10, marketPrice: 15, currency: "USD" },
      company: {
        metrics: {
          valuationDCF: { quality: "HIGH", upsidePct: 0.46 },
          CashROECurrent: 0.1,
          CfoToNetIncomeCurrent: 1,
          FCFConversionCurrent: 0.5,
        },
      },
      thesis: { payload: { upsidePct: 0.52, status: "open" } },
    };
    assert.equal(evaluateHoldingHealth(base).action, "HOLD");

    const cash = evaluateHoldingHealth({
      ...base,
      company: {
        metrics: { ...base.company.metrics, CashROECurrent: 0 },
      },
    });
    assert.equal(cash.action, "SELL");
    assert.ok(cash.reasons.includes("cash_quality_broken"));

    const stop = evaluateHoldingHealth({
      ...base,
      position: { ...base.position, marketPrice: 9 },
      thesis: { payload: { ...base.thesis.payload, plannedStopLoss: 10 } },
    });
    assert.equal(stop.action, "SELL");
    assert.ok(stop.reasons.includes("stop_loss_breached"));

    const target = evaluateHoldingHealth({
      ...base,
      position: { ...base.position, marketPrice: 21 },
      thesis: { payload: { ...base.thesis.payload, plannedTakeProfit: 20 } },
    });
    assert.equal(target.action, "SELL");
    assert.ok(target.reasons.includes("take_profit_reached"));

    const missing = evaluateHoldingHealth({
      position: { symbol: "GE.US", quantity: 10, marketPrice: 15, currency: "USD" },
      company: { metrics: { valuationDCF: { quality: "HIGH" } } },
      thesis: { payload: { status: "open" } },
    });
    assert.equal(missing.action, "HOLD");
  });
});
