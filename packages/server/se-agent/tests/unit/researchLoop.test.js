import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seatDecisionFact, missingBuyFact, comparisonScreenFact } from "../../src/decisions/decisionFocus.js";
import { isDecisionPrompt, replyTokenBudget } from "../../src/llm/replyBudget.js";
import {
  caseToOpportunity,
  comparisonPrompt,
  formatOpportunityThesis,
  keepBestOpportunities,
  opportunityConviction,
  qualifiedOpportunity,
  POOL_SIZE,
} from "../../src/journal/opportunitySlate.js";
import {
  evidenceFromToolResult,
  fingerprint,
  firstTradableSymbol,
  orderedScreenSymbols,
  orderSymbolsForTrade,
  receiptBody,
  refreshScreenSummary,
  screenWalkSymbols,
  triageCursorSymbols,
  weekendReadyQueue,
} from "../../src/research/researchCase.js";
import { supplementOpenMarkets } from "../../src/research/openExchangeBatch.js";
import {
  executeOpenMarketBuy,
  executeOpenMarketSell,
  openMarketBuyPlan,
} from "../../src/decisions/openMarketBuy.js";
import { formatMemoryForPrompt } from "../../src/journal/agentTraderMemory.js";
import { createCloseResearchCaseTool } from "../../src/tools/closeResearchCase.js";
import { extractStoredCompanyPrice } from "../../src/decisions/portfolioManager.js";
import { finiteReading } from "../../src/shared/numbers.js";
import { classifyHeatmapCompany } from "../../src/decisions/screenTriage.js";
import { confirmedEarningsBySymbol } from "../../src/research/filingPriority.js";
import { agentMetricWeight, scoreStoredMetrics } from "../../src/shapers/agentScreenRank.js";
import { createMemoryResearchStore } from "../../src/research/researchStore.js";
import {
  beginResearchPass,
  closeOpenResearchCase,
  finishResearchPass,
  formatCaseReceipt,
  gateResearchTool,
  nextFreshSymbol,
  recordEndedPass,
} from "../../src/research/researchController.js";
import { handleToolCall } from "../../src/agent/toolGateway.js";
import { settlePass } from "../../src/agent/passReporter.js";
import { validateDecision } from "../../src/agent/decisionValidator.js";
import { readinessAfterClose, settleReadinessPass } from "../../src/decisions/readinessAfterClose.js";
import { runAgentLoop } from "../../src/runAgentLoop.js";
import { exchangeLabel, symbolExchangeSession } from "../../src/sessions/exchangeSessions.js";
import {
  collectDecisionProblems,
  mergeDecisionProblems,
  openMarketScreenProblems,
} from "../../src/decisions/decisionProblems.js";

const NOW = new Date("2026-10-29T13:00:00.000Z");
/** US regular session so slate seating sees live exchanges in unit tests. */
const SLATE_SESSION_OPEN = new Date("2026-11-18T16:00:00.000Z");

/** US session open (NYSE); use for ranked .US pairs so open-batch includes both names. */
const US_MKT_OPEN = new Date("2026-10-29T17:00:00.000Z");

function tslaDive() {
  return {
    companies: [
      {
        symbol: "TSLA.US",
        models: {
          dcf: { quality: "N/A", reasonCode: "NEG_FCF", upsidePct: null },
          lynch: { upsidePct: -0.83, quality: "MEDIUM" },
        },
        metrics: { PriceChange1Y: 0.47 },
      },
    ],
  };
}

describe("TSLA research replay", () => {
  it("closes Tesla from saved evidence and moves to the next symbol", async () => {
    const store = createMemoryResearchStore();
    const calls = { screen: 0, deep: 0, peer: 0, filing: 0 };

    await gateResearchTool(store, {
      name: "screen_stocks_heatmap",
      input: { viewId: "top-triage-6m" },
      now: NOW,
      execute: async () => {
        calls.screen += 1;
        return {
          matchedCountAfterFilter: 2,
          companies: [{ symbol: "TSLA.US" }, { symbol: "AAPL.US" }],
        };
      },
    });

    await gateResearchTool(store, {
      name: "get_company_deep_dive",
      input: { symbols: ["TSLA.US"] },
      now: NOW,
      execute: async () => {
        calls.deep += 1;
        return tslaDive();
      },
    });
    await gateResearchTool(store, {
      name: "get_metric_peer_evidence",
      input: { symbol: "TSLA.US", metric: "ValuationDCF_Upside" },
      now: NOW,
      execute: async () => {
        calls.peer += 1;
        return { health: "good" };
      },
    });
    await gateResearchTool(store, {
      name: "get_company_disclosures",
      input: { symbol: "TSLA.US" },
      now: NOW,
      execute: async () => {
        calls.filing += 1;
        return { items: [], unreachable: [{ reasonCode: "no_attachment_url" }] };
      },
    });

    await gateResearchTool(store, {
      name: "get_company_deep_dive",
      input: { symbols: ["TSLA.US"] },
      now: NOW,
      execute: async () => {
        calls.deep += 1;
        return tslaDive();
      },
    });
    await gateResearchTool(store, {
      name: "get_metric_peer_evidence",
      input: { symbol: "TSLA.US", metric: "ValuationDCF_Upside" },
      now: NOW,
      execute: async () => {
        calls.peer += 1;
        return { health: "good" };
      },
    });
    await gateResearchTool(store, {
      name: "get_company_disclosures",
      input: { symbol: "TSLA.US" },
      now: NOW,
      execute: async () => {
        calls.filing += 1;
        return { items: [] };
      },
    });

    assert.equal(calls.deep, 1);
    assert.equal(calls.peer, 1);
    assert.equal(calls.filing, 1);

    const receipt = formatCaseReceipt(await store.getOpenCase());
    assert.match(receipt, /NOT_APPLICABLE/);
    assert.match(receipt, /NEG_FCF/);
    assert.match(receipt, /UNREADABLE/);

    const openBeforePass = await store.getOpenCase();
    await store.saveCase({
      ...openBeforePass,
      startedAt: US_MKT_OPEN.toISOString(),
    });
    await beginResearchPass(store, US_MKT_OPEN, true);
    const closed = await finishResearchPass(store, {
      now: US_MKT_OPEN,
      marketOpen: true,
      stepLimit: true,
    });
    assert.equal(closed.status, "DEFERRED");
    assert.equal(closed.symbol, "TSLA.US");
    assert.equal(qualifiedOpportunity(closed), null);
    assert.equal(keepBestOpportunities([], []).opportunities.length, 0);

    assert.equal(await store.getOpenCase(), null);
    let aaplFetches = 0;
    await gateResearchTool(store, {
      name: "get_company_deep_dive",
      input: { symbols: ["AAPL.US"] },
      now: NOW,
      execute: async () => {
        aaplFetches += 1;
        return {
          companies: [
            { symbol: "AAPL.US", models: { dcf: { quality: "HIGH", upsidePct: 0.2 } } },
          ],
        };
      },
    });
    assert.equal(aaplFetches, 1);
    assert.equal((await store.getOpenCase()).symbol, "AAPL.US");

    await gateResearchTool(store, {
      name: "screen_stocks_heatmap",
      input: { viewId: "top-triage-6m" },
      now: NOW,
      execute: async () => {
        calls.screen += 1;
        return { companies: [{ symbol: "TSLA.US" }, { symbol: "AAPL.US" }] };
      },
    });
    assert.equal(calls.screen, 1);

    const decisions = await store.listDecisions();
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].decision, "NO_TRADE");
    assert.equal(decisions[0].researchOutcome, "DEFERRED");
    assert.equal(decisions[0].symbol, "TSLA.US");
    assert.ok(decisions[0].evidenceIds.length >= 1);
  });

  it("releases an unresearched screen name instead of blocking the name being investigated", async () => {
    const store = createMemoryResearchStore();
    await store.claimSymbol("BKE1.MU", NOW, false);
    let fetches = 0;
    const gated = await gateResearchTool(store, {
      name: "get_company_deep_dive",
      input: { symbols: ["TSLA.US"] },
      now: NOW,
      execute: async () => {
        fetches += 1;
        return tslaDive();
      },
    });
    assert.equal(fetches, 1);
    assert.equal(gated.executed, true);
    assert.equal((await store.getOpenCase()).symbol, "TSLA.US");
    const released = await store.latestCase("BKE1.MU");
    assert.equal(released.status, "DEFERRED");
    assert.equal(released.nextEligibleAt, null);
    assert.match(released.reason, /never researched/);
  });

  it("closes a researched case when the step limit is reached", async () => {
    const store = createMemoryResearchStore();
    await gateResearchTool(store, {
      name: "get_company_deep_dive",
      input: { symbols: ["TSLA.US"] },
      now: NOW,
      execute: async () => tslaDive(),
    });
    const closed = await finishResearchPass(store, { now: NOW, marketOpen: true, stepLimit: true });
    assert.equal(closed.status, "DEFERRED");
    assert.equal(closed.symbol, "TSLA.US");
    assert.match(closed.reason, /Step limit/);
    assert.equal(closed.findings.dcf.status, "NOT_APPLICABLE");
  });

  it("ends the pass when saved 21C.STU evidence is requested again", async () => {
    const store = createMemoryResearchStore();
    const pass = { delivered: new Set() };
    let fetches = 0;
    const call = () =>
      handleToolCall({
        store,
        name: "get_company_deep_dive",
        input: { symbols: ["21C.STU"] },
        now: NOW,
        pass,
        execute: async () => {
          fetches += 1;
          return {
            companies: [
              {
                symbol: "21C.STU",
                models: { dcf: { quality: "HIGH", upsidePct: 0.1, reasonCode: null } },
              },
            ],
          };
        },
      });
    const first = await call();
    const second = await call();
    assert.equal(first.action, "RETURN_RECEIPT");
    assert.equal(second.action, "RETURN_RECEIPT");
    assert.equal(second.blocked, true);
    assert.match(second.content.summary, /already read/);
    assert.equal(fetches, 1);
  });

  it("rejects a close whose reason is about a different ticker", async () => {
    const store = createMemoryResearchStore();
    await store.claimSymbol("000928.SHE", NOW);
    assert.throws(
      () =>
        validateDecision(
          {
            symbol: "000928.SHE",
            reason: "TSLA.US has DCF quality N/A (NEG_FCF) and Lynch upside -82.8%.",
          },
          { symbol: "000928.SHE" },
          []
        ),
      (error) => error.code === "DECISION_SYMBOL_MISMATCH"
    );
    const closed = await closeOpenResearchCase(store, {
      outcome: "REJECTED",
      reason: "TSLA.US has DCF quality N/A (NEG_FCF).",
      now: NOW,
      marketOpen: true,
    });
    assert.equal(closed.error, "DECISION_SYMBOL_MISMATCH");
    assert.equal((await store.getOpenCase()).symbol, "000928.SHE");
    assert.equal((await store.listDecisions()).length, 0);
  });

  it("defers an empty Buydy payload without another fetch", async () => {
    const store = createMemoryResearchStore();
    let fetches = 0;
    const run = () =>
      gateResearchTool(store, {
        name: "get_company_deep_dive",
        input: { symbols: ["ZZZZ.US"] },
        now: NOW,
        execute: async () => {
          fetches += 1;
          return { companies: [{ symbol: "ZZZZ.US", models: { dcf: null } }] };
        },
      });
    await run();
    await run();
    assert.equal(fetches, 1);
    const open = await store.getOpenCase();
    assert.equal(open.findings.dcf.status, "NOT_AVAILABLE");
    // A buy still owes every gap phrase (code writes them into a reject or defer).
    const denied = await closeOpenResearchCase(store, {
      outcome: "QUALIFIED",
      reason: "Buydy returned no usable fields",
      now: NOW,
      marketOpen: true,
    });
    assert.equal(denied.error, "BRIEFING_GAP");
    assert.ok(denied.gaps.includes("DCF upside raw"));
    assert.ok(denied.gaps.includes("EBITDA raw"));
    const closed = await closeOpenResearchCase(store, {
      outcome: "DEFERRED",
      reason: `Buydy returned no usable fields. ${denied.gaps.join("; ")}. These gaps mean it does not rank.`,
      now: NOW,
      marketOpen: true,
    });
    assert.equal(closed.status, "DEFERRED");
    assert.equal(closed.symbol, "ZZZZ.US");
  });

  it("does not hand a closed 21C.STU receipt back on the next pass", async () => {
    const store = createMemoryResearchStore();
    const pass = { delivered: new Set() };
    let fetches = 0;
    await gateResearchTool(store, {
      name: "screen_stocks_heatmap",
      input: { viewId: "top-triage-6m" },
      now: NOW,
      execute: async () => ({
        companies: [{ symbol: "21C.STU" }],
      }),
    });
    const dive = (delivered) =>
      handleToolCall({
        store,
        name: "get_company_deep_dive",
        input: { symbols: ["21C.STU"] },
        now: NOW,
        pass: delivered,
        execute: async () => {
          fetches += 1;
          return {
            companies: [
              {
                symbol: "21C.STU",
                models: { dcf: { quality: "HIGH", upsidePct: 0.1, reasonCode: null } },
              },
            ],
          };
        },
      });
    await dive(pass);
    const repeated = await dive(pass);
    assert.equal(repeated.blocked, true);
    assert.match(repeated.content.summary, /already read/);
    await finishResearchPass(store, {
      now: NOW,
      marketOpen: true,
      stepLimit: true,
      reason: "Same saved evidence was requested again",
    });
    const blocked = await dive({ delivered: new Set() });
    assert.equal(blocked.action, "RETURN_RECEIPT");
    assert.equal(blocked.blocked, true);
    assert.equal(blocked.cached, false);
    assert.match(blocked.content.summary, /21C\.STU is DEFERRED/);
    assert.equal(fetches, 1);
    const next = await recordEndedPass(store, {
      fingerprint: null,
      excludeSymbol: "21C.STU",
      now: NOW,
    });
    assert.equal(next, null);
    const replay = await dive({ delivered: new Set() });
    assert.equal(replay.blocked, true);
    assert.doesNotMatch(JSON.stringify(replay.content), /0\.1/);
    assert.equal(fetches, 1);
    const begun = await beginResearchPass(store, NOW, true);
    assert.equal(begun.case, null);
  });

  it("keeps the open case when a search with no symbol is repeated", async () => {
    const store = createMemoryResearchStore();
    let searches = 0;
    await gateResearchTool(store, {
      name: "screen_stocks_heatmap",
      input: { viewId: "top-triage-6m" },
      now: NOW,
      execute: async () => ({
        companies: [{ symbol: "21C.STU" }],
      }),
    });
    await handleToolCall({
      store,
      name: "get_company_deep_dive",
      input: { symbols: ["21C.STU"] },
      now: NOW,
      pass: { delivered: new Set() },
      execute: async () => ({
        companies: [{ symbol: "21C.STU", models: { dcf: { quality: "HIGH", upsidePct: 0.1 } } }],
      }),
    });
    const pass = { delivered: new Set() };
    const search = (delivered) =>
      handleToolCall({
        store,
        name: "search_stocks_and_universe",
        input: {},
        now: NOW,
        pass: delivered,
        execute: async () => {
          searches += 1;
          return { companies: [] };
        },
      });
    const first = await search(pass);
    assert.equal(first.action, "RETURN_RECEIPT");
    assert.equal(first.blocked, true);
    assert.match(first.content.summary, /Close 21C\.STU/);
    assert.equal(searches, 0);
    assert.equal((await store.getOpenCase()).symbol, "21C.STU");
    assert.equal((await store.getOpenCase()).callsUsed, 1);
  });

  it("names the one next tool after a deep dive", async () => {
    const store = createMemoryResearchStore();
    await gateResearchTool(store, {
      name: "get_company_deep_dive",
      input: { symbols: ["APE.AU"] },
      now: NOW,
      execute: async () => ({
        companies: [
          {
            symbol: "APE.AU",
            company: { sector: "Financial Services" },
            models: { dcf: { quality: "HIGH", upsidePct: 0.2 } },
            metrics: { ValuationDCF_Upside: 0.2 },
          },
        ],
      }),
    });
    assert.match(formatCaseReceipt(await store.getOpenCase()), /get_company_disclosures for APE\.AU/);
    await gateResearchTool(store, {
      name: "get_company_disclosures",
      input: { symbol: "APE.AU" },
      now: NOW,
      execute: async () => ({ items: [], unreachable: [{ reasonCode: "no_attachment_url" }] }),
    });
    const receipt = formatCaseReceipt(await store.getOpenCase());
    assert.match(receipt, /get_metric_peer_evidence/);
    assert.match(receipt, /Financial Services/);
    assert.match(receipt, /Higher is better/);
  });

  it("reads the stronger screen percentile before a weaker name", async () => {
    const store = createMemoryResearchStore();
    await store.saveEvidence("screen:ranked", {
      operation: "screen",
      tool: "screen_stocks_heatmap",
      fetchedAt: US_MKT_OPEN.toISOString(),
      symbols: ["WEAK.US", "STRONG.US"],
      ranks: [
        { symbol: "WEAK.US", standing: 0.2 },
        { symbol: "STRONG.US", standing: 0.8 },
      ],
    });
    assert.equal(await nextFreshSymbol(store, { now: US_MKT_OPEN }), "STRONG.US");
    const blocked = await handleToolCall({
      store,
      name: "get_company_deep_dive",
      input: { symbols: ["WEAK.US"] },
      now: US_MKT_OPEN,
      pass: { delivered: new Set() },
      execute: async () => ({ companies: [] }),
    });
    assert.equal(blocked.blocked, true);
    assert.match(blocked.content.summary, /Research STRONG\.US first/);
    assert.equal(blocked.content.next, "STRONG.US");
  });

  it("seats a qualified case from stored findings", () => {
    const seated = qualifiedOpportunity({
      status: "QUALIFIED",
      symbol: "CBK.DU",
      reason: "DCF fair value with HIGH quality",
      findings: {
        dcf: { status: "OBSERVED", quality: "HIGH", value: 0.34 },
        lynchUpside: { status: "OBSERVED", value: -0.14 },
      },
    });
    assert.equal(seated.symbol, "CBK.DU");
    assert.equal(seated.dcfQuality, "HIGH");
    assert.equal(seated.signs.lynchUpside, -0.14);
  });

  it("resumes an open checkpoint without a new pass or another deep dive", async () => {
    const store = createMemoryResearchStore();
    let fetches = 0;
    const first = await handleToolCall({
      store,
      name: "get_company_deep_dive",
      input: { symbols: ["TSLA.US"] },
      now: NOW,
      pass: { delivered: new Set() },
      execute: async () => {
        fetches += 1;
        return tslaDive();
      },
    });
    await store.noteShown(first.progress);
    const before = (await store.getOpenCase()).passCount;
    const begun = await beginResearchPass(store, US_MKT_OPEN, true);
    assert.equal(begun.resume, true);
    assert.equal((await store.getOpenCase()).passCount, before);
    assert.match(begun.checkpoint.lastTool, /deep_dive/);
    const again = await handleToolCall({
      store,
      name: "get_company_deep_dive",
      input: { symbols: ["TSLA.US"] },
      now: NOW,
      pass: { delivered: new Set(begun.checkpoint.shownFingerprints) },
      execute: async () => {
        fetches += 1;
        return tslaDive();
      },
    });
    assert.equal(again.blocked, true);
    assert.match(again.content.summary, /already read/);
    assert.equal(fetches, 1);
  });

  it("keeps the open case when a search is repeated and does not restore the previous name", async () => {
    const store = createMemoryResearchStore();
    await gateResearchTool(store, {
      name: "screen_stocks_heatmap",
      input: { viewId: "top-triage-6m" },
      now: NOW,
      execute: async () => ({
        companies: [{ symbol: "FTK.HM" }, { symbol: "0EC.F" }],
      }),
    });
    await store.claimSymbol("FTK.HM", NOW, true);
    const before = (await store.getOpenCase()).callsUsed;
    let step = 0;
    const reply = (name, input) => ({
      stopReason: "tool_use",
      text: "",
      content: [{ type: "tool_use", id: `call_${step}`, name, input }],
      toolUseBlocks: [{ type: "tool_use", id: `call_${step}`, name, input }],
      usage: { inputTokens: 1, outputTokens: 1 },
      truncated: false,
    });
    const result = await runAgentLoop({
      userMessage: "Research the open case.",
      maxIterations: 6,
      principal: { sub: "local-owner", role: "system-scheduler" },
      env: { AGENT_LLM_THINK: "false" },
      researchStore: store,
      tools: [
        {
          name: "ask_buydy_interface",
          description: "Ask",
          input_schema: { type: "object", properties: { question: { type: "string" } } },
          execute: async () => ({ summary: "catalog" }),
        },
        {
          name: "search_stocks_and_universe",
          description: "Search",
          input_schema: { type: "object", properties: {} },
          execute: async () => ({ companies: [] }),
        },
      ],
      completeMessages: async () => {
        step += 1;
        if (step === 1) return reply("ask_buydy_interface", { question: "what can I use" });
        if (step === 2 || step === 3) return reply("search_stocks_and_universe", {});
        return {
          stopReason: "stop",
          text: "Stay on the open case.",
          content: [{ type: "text", text: "Stay on the open case." }],
          toolUseBlocks: [],
          usage: { inputTokens: 1, outputTokens: 1 },
          truncated: false,
        };
      },
    });
    assert.notEqual(result.stopReason, "repeated_evidence");
    const open = await store.getOpenCase();
    assert.equal(open.symbol, "FTK.HM");
    assert.equal(open.callsUsed, before);
    const settled = settlePass(result, { investigating: "0EC.F" });
    assert.notEqual(settled.investigating, "0EC.F");
    assert.equal(settled.investigating, "FTK.HM");
  });

  it("keeps buy-bar cash readings when the sign cap is full", () => {
    const signs = { ValuationDCF_Upside: 0.8 };
    for (let i = 0; i < 45; i += 1) signs[`Aaa${String(i).padStart(2, "0")}`] = i + 1;
    signs.CashROECurrent = 0.1;
    signs.CfoToNetIncomeCurrent = 1.2;
    signs.FCFConversionCurrent = 0.8;
    const { opportunities } = keepBestOpportunities(
      [],
      [
        {
          symbol: "000270.KO",
          type: "stock",
          dcfQuality: "HIGH",
          signs,
        },
      ]
    );
    const kept = opportunities[0].signs;
    assert.equal(kept.FCFConversionCurrent, 0.8);
    assert.equal(kept.CashROECurrent, 0.1);
    assert.equal(kept.CfoToNetIncomeCurrent, 1.2);
    assert.equal(kept.ValuationDCF_Upside, 0.8);
    assert.ok(Object.keys(kept).length <= 40);
  });

  it("keeps a buy-bar reading when a later pass adds it to a capped slate", () => {
    const signs = { ValuationDCF_Upside: 0.8, CashROECurrent: 0.1, CfoToNetIncomeCurrent: 1.2 };
    for (let i = 0; i < 40; i += 1) signs[`Aaa${String(i).padStart(2, "0")}`] = i + 1;
    const first = keepBestOpportunities(
      [],
      [{ symbol: "000270.KO", type: "stock", dcfQuality: "HIGH", signs }]
    );
    const next = keepBestOpportunities(first.opportunities, [
      {
        symbol: "000270.KO",
        type: "stock",
        dcfQuality: "HIGH",
        signs: { FCFConversionCurrent: 0.8 },
      },
    ]);
    const kept = next.opportunities[0].signs;
    assert.equal(kept.FCFConversionCurrent, 0.8);
    assert.equal(kept.CashROECurrent, 0.1);
    assert.equal(kept.CfoToNetIncomeCurrent, 1.2);
  });

  it("names missing briefing lines when two stocks are compared", () => {
    const { opportunities } = keepBestOpportunities(
      [
        {
          symbol: "OLD.US",
          type: "stock",
          signs: { ValuationDCF_Upside: 0.2, EBITDACurrent: 10 },
          score: 0,
          reason: "Filled an open spot.",
          compared: [],
        },
      ],
      [
        {
          symbol: "NEW.US",
          type: "stock",
          signs: { ValuationDCF_Upside: 0.8, PriceToEarningsCurrent: 12 },
        },
      ]
    );
    const next = opportunities.find((row) => row.symbol === "NEW.US");
    assert.match(next.reason, /ahead by 1/);
    assert.match(next.reason, /Missing here: .*EBITDA raw/);
    assert.match(next.reason, /Missing on OLD\.US: .*P\/E raw/);
    assert.ok(next.compared.some((row) => row.result === "missing_here" && /EBITDA raw/.test(row.metric)));
    assert.ok(next.compared.some((row) => row.result === "missing_both" && /Lynch upside raw/.test(row.metric)));
  });

  it("uses a sector percentile when the sectors differ and ignores a raw lead", () => {
    const blocked = keepBestOpportunities(
      [
        {
          symbol: "OLD.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.9, "sector:ValuationDCF_Upside": 0.5 },
          score: 1,
          reason: "Seated.",
          compared: [],
        },
        {
          symbol: "A.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.1 },
          score: 0,
          reason: "Seated.",
          compared: [],
        },
        {
          symbol: "B.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.1 },
          score: 0,
          reason: "Seated.",
          compared: [],
        },
        {
          symbol: "C.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.1 },
          score: 0,
          reason: "Seated.",
          compared: [],
        },
        {
          symbol: "D.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.1 },
          score: 0,
          reason: "Seated.",
          compared: [],
        },
        {
          symbol: "E.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.1 },
          score: 0,
          reason: "Seated.",
          compared: [],
        },
        {
          symbol: "F.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.1 },
          score: 0,
          reason: "Seated.",
          compared: [],
        },
        {
          symbol: "G.US",
          type: "stock",
          sector: "Financials",
          signs: { ValuationDCF_Upside: 0.1 },
          score: 0,
          reason: "Seated.",
          compared: [],
        },
      ],
      [
        {
          symbol: "NEW.US",
          type: "stock",
          sector: "Basic Materials",
          signs: { ValuationDCF_Upside: 0.9, "sector:FCFYieldCurrent": 0.74 },
        },
      ]
    );
    assert.equal(blocked.opportunities.length, POOL_SIZE);
    assert.equal(
      blocked.opportunities.some((row) => row.symbol === "NEW.US"),
      false
    );

    const sharedPeers = {
      "sector:ValuationDCF_Upside": 0.4,
      ...Object.fromEntries(
        ["M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10", "M11"].map(
          (id) => [`sector:${id}`, 0.5]
        )
      ),
    };
    const seatedPeer = (symbol) => ({
      symbol,
      type: "stock",
      sector: "Financials",
      signs: sharedPeers,
      score: 0,
      reason: "Seated.",
      compared: [],
    });
    const taken = keepBestOpportunities(
      ["OLD.US", "A.US", "B.US", "C.US", "D.US", "E.US", "F.US", "G.US"].map(seatedPeer),
      [
        {
          symbol: "NEW.US",
          type: "stock",
          sector: "Basic Materials",
          dcfQuality: "HIGH",
          upsidePct: 0.6,
          signs: {
            ...sharedPeers,
            "sector:ValuationDCF_Upside": 0.8,
            ValuationDCF_Upside: 0.6,
            CashROECurrent: 0.2,
            CfoToNetIncomeCurrent: 1,
            FCFConversionCurrent: 0.8,
          },
          cashQuality: {
            quality: "HIGH",
            cashRoe: 0.2,
            cfoToNetIncome: 1,
            fcfConversion: 0.8,
            reasonCode: null,
          },
        },
      ],
      SLATE_SESSION_OPEN.toISOString(),
      { now: SLATE_SESSION_OPEN }
    );
    const next = taken.opportunities.find((row) => row.symbol === "NEW.US");
    assert.ok(next);
    assert.match(next.reason, /ValuationDCF_Upside sector percentile: 0\.8 vs 0\.4/);
    assert.match(next.reason, /Raw levels were not used/);
    assert.equal(next.duel.netScore, 1);
  });

  it("asks for one sector screen when the table has a metric this company does not", async () => {
    const text = comparisonPrompt(
      {
        symbol: "NEW.US",
        findings: {
          profile: { sector: "Basic Materials" },
          ValuationDCF_Upside: { value: 0.2 },
        },
      },
      [
        {
          symbol: "OLD.US",
          type: "stock",
          sector: "Financials",
          signs: { "sector:FCFYieldCurrent": 0.7 },
        },
      ]
    );
    assert.match(text, /screen_stocks_heatmap/);
    assert.match(text, /FCFYieldCurrent/);
    assert.match(text, /no viewId/);
    assert.match(text, /does not create the metric/);

    const store = createMemoryResearchStore();
    await store.claimSymbol("NEW.US", NOW);
    const open = await store.getOpenCase();
    await store.saveCase({
      ...open,
      callsUsed: 1,
      findings: {
        profile: { status: "OBSERVED", sector: "Basic Materials" },
        ValuationDCF_Upside: { status: "OBSERVED", value: 0.2 },
      },
    });
    const blocked = await handleToolCall({
      store,
      name: "screen_stocks_heatmap",
      input: { viewId: "top-triage-6m" },
      now: US_MKT_OPEN,
      pass: { delivered: new Set() },
      execute: async () => ({ companies: [] }),
    });
    assert.equal(blocked.blocked, true);
    let ran = false;
    const allowed = await handleToolCall({
      store,
      name: "screen_stocks_heatmap",
      input: {
        metrics: ["FCFYieldCurrent"],
        groupBy: "sector",
        groupName: "Basic Materials",
        onlyComplete: false,
      },
      now: US_MKT_OPEN,
      pass: { delivered: new Set() },
      execute: async () => {
        ran = true;
        return { companies: [{ symbol: "OTHER.US", opportunityScore: 0.4 }] };
      },
    });
    assert.equal(ran, true);
    assert.notEqual(allowed.blocked, true);
    assert.equal(await store.latestFreshScreen(US_MKT_OPEN), null);
  });

  it("names one missing fact only when the seat is one round from changing", () => {
    assert.equal(
      seatDecisionFact({
        symbol: "NEW.US",
        score: 4,
        compared: [{ result: "won" }],
      }),
      null
    );
    assert.equal(
      seatDecisionFact({
        symbol: "NEW.US",
        score: 0,
        compared: [],
        reason: "Filled an open spot.",
      }),
      null
    );
    const even = seatDecisionFact({
      symbol: "NEW.US",
      score: 0,
      compared: [
        { result: "tie", metric: "P/E sector percentile", value: 0.4, other: 0.4, otherSymbol: "OLD.US" },
        {
          result: "missing_here",
          peer: true,
          metric: "FCF Yield sector percentile",
          other: 0.7,
          otherSymbol: "OLD.US",
        },
      ],
    });
    assert.equal(even.complete, false);
    assert.match(even.text, /Missing FCF Yield sector percentile on NEW\.US/);
    assert.match(even.text, /OLD\.US has it \(0\.7\)/);
    assert.match(even.text, /takes the seat/);
    const done = seatDecisionFact({
      symbol: "NEW.US",
      score: 1,
      compared: [{ result: "won", metric: "FCF Yield sector percentile", value: 0.8, other: 0.4, otherSymbol: "OLD.US" }],
    });
    assert.equal(done.complete, true);
    assert.equal(done.text, "The call is complete.");
    assert.match(
      missingBuyFact({
        symbol: "NEW.US",
        type: "stock",
        dcfQuality: "HIGH",
        cashQuality: {
          quality: "HIGH",
          cashRoe: 0.1,
          cfoToNetIncome: 1.2,
          fcfConversion: null,
          reasonCode: null,
        },
        signs: { ValuationDCF_Upside: 0.8, CashROECurrent: 0.1, CfoToNetIncomeCurrent: 1.2 },
      }),
      /Missing FCFConversionCurrent/
    );
    assert.equal(
      missingBuyFact({
        symbol: "NEW.US",
        type: "stock",
        dcfQuality: "HIGH",
        cashQuality: {
          quality: "HIGH",
          cashRoe: 0.1,
          cfoToNetIncome: 1.2,
          fcfConversion: 0.4,
          reasonCode: null,
        },
        signs: {
          ValuationDCF_Upside: 0.8,
          CashROECurrent: 0.1,
          CfoToNetIncomeCurrent: 1.2,
          FCFConversionCurrent: 0.4,
        },
      }),
      null
    );
    assert.match(
      comparisonScreenFact(
        [
          {
            name: "screen_stocks_heatmap",
            ok: true,
            arguments: { metrics: ["FCFYieldCurrent"], groupName: "Basic Materials" },
            listedSymbols: ["OTHER.US"],
            matchedCount: 1,
          },
        ],
        "NEW.US"
      ),
      /did not include it/
    );
    assert.equal(isDecisionPrompt("Required next action: close_research_case for NEW.US."), true);
    assert.equal(isDecisionPrompt("Screen an open market again."), false);
    const noon = new Date("2026-11-03T18:00:00.000Z");
    assert.equal(replyTokenBudget({ iteration: 1, maxIterations: 20, now: noon, decision: true }).tokens, 2400);
    assert.equal(replyTokenBudget({ iteration: 1, maxIterations: 20, now: noon, decision: false }).tokens, 1120);
  });

  it("opens one fund and names the missing label readings", async () => {
    const store = createMemoryResearchStore();
    const gated = await gateResearchTool(store, {
      name: "screen_etf_heatmap",
      input: { symbol: "VOO.US", labels: ["large-cap"] },
      now: NOW,
      execute: async () => ({
        focusedSymbol: "VOO.US",
        groups: [
          {
            labelId: "large-cap",
            members: [
              {
                symbol: "VOO.US",
                raw: { etfExpenseRatio: 0.0003, dividendYield: 0.013 },
                percentiles: { etfExpenseRatio: 0.2 },
              },
            ],
          },
        ],
      }),
    });
    assert.equal(gated.executed, true);
    const open = await store.getOpenCase();
    assert.equal(open.symbol, "VOO.US");
    const receipt = formatCaseReceipt(open);
    assert.match(receipt, /Fund label: large-cap/);
    assert.match(receipt, /expense ratio 0.0003/);
    assert.match(receipt, /1Y return raw/);
    assert.doesNotMatch(receipt, /1Y return label percentile/);
    // A buy still owes every gap phrase (code writes them into a reject or defer).
    const denied = await closeOpenResearchCase(store, {
      outcome: "QUALIFIED",
      reason: "Cheap large-cap fund",
      now: NOW,
      marketOpen: true,
    });
    assert.equal(denied.error, "BRIEFING_GAP");
    assert.ok(denied.gaps.includes("1Y return raw"));
    const { opportunities } = keepBestOpportunities(
      [
        {
          symbol: "SPY.US",
          type: "etf",
          etfLabel: "large-cap",
          signs: { etfExpenseRatio: 0.0009, "label:etfExpenseRatio": 0.4 },
          score: 0,
          reason: "Filled an open spot.",
          compared: [],
        },
      ],
      [
        {
          symbol: "VOO.US",
          type: "etf",
          etfLabel: "large-cap",
          signs: { etfExpenseRatio: 0.0003, "label:dividendYield": 0.8 },
        },
      ]
    );
    const next = opportunities.find((row) => row.symbol === "VOO.US");
    assert.equal(next.type, "etf");
    assert.match(next.reason, /ahead by 1/);
    assert.match(next.reason, /lower is better/);
    assert.match(next.reason, /Missing here: .*expense ratio label percentile/);
    assert.match(next.reason, /1Y return raw/);
  });

  it("keeps the listed order when another market is open", async () => {
    const store = createMemoryResearchStore();
    await store.saveEvidence("screen:venues", {
      operation: "screen",
      tool: "screen_stocks_heatmap",
      fetchedAt: NOW.toISOString(),
      symbols: ["000776.SHE", "AAPL.US", "SAP.XETRA"],
      ranks: [
        { symbol: "000776.SHE", standing: 0.9 },
        { symbol: "AAPL.US", standing: 0.6 },
        { symbol: "SAP.XETRA", standing: 0.2 },
      ],
    });
    assert.equal(await nextFreshSymbol(store, { now: NOW }), "SAP.XETRA");
    const sessionFor = (symbol) => symbolExchangeSession(symbol, NOW);
    assert.equal(firstTradableSymbol(["RELIANCE.NSE", "AAPL.US"], sessionFor, NOW), "RELIANCE.NSE");
    const evening = new Date("2026-10-29T22:00:00.000Z");
    assert.equal(
      firstTradableSymbol(["AAPL.US", "BHP.AU"], (symbol) => symbolExchangeSession(symbol, evening), evening),
      "AAPL.US"
    );
    const blocked = await handleToolCall({
      store,
      name: "get_company_deep_dive",
      input: { symbols: ["000776.SHE"] },
      now: NOW,
      pass: { delivered: new Set() },
      execute: async () => ({ companies: [] }),
    });
    assert.equal(blocked.blocked, true);
    assert.match(blocked.content.summary, /open batch/);
    assert.match(blocked.content.summary, /Research SAP\.XETRA first/);
    assert.equal(blocked.content.next, "SAP.XETRA");
  });

  it("reads a ready open name before an open name the bar cannot read", async () => {
    const negative = classifyHeatmapCompany({
      symbol: "LVS.MX",
      dcfQuality: "HIGH",
      raw: {
        ValuationDCF_Upside: -0.25,
        CashROECurrent: 0.1,
        CfoToNetIncomeCurrent: 1,
        FCFConversionCurrent: 1,
      },
    });
    assert.equal(negative.bucket, "out");
    assert.equal(negative.field, "ValuationDCF_Upside");
    const missing = classifyHeatmapCompany({
      symbol: "GAP.MX",
      dcfQuality: "HIGH",
      raw: { ValuationDCF_Upside: 0.8, CashROECurrent: 0.2, CfoToNetIncomeCurrent: 1 },
    });
    assert.equal(missing.bucket, "unreadable");
    const ready = classifyHeatmapCompany({
      symbol: "SAP.XETRA",
      dcfQuality: "HIGH",
      raw: {
        ValuationDCF_Upside: 0.8,
        CashROECurrent: 0.2,
        CfoToNetIncomeCurrent: 1.2,
        FCFConversionCurrent: 1.1,
      },
    });
    assert.equal(ready.bucket, "ready");
    const store = createMemoryResearchStore();
    await store.saveEvidence("screen:triage", {
      operation: "screen",
      tool: "screen_stocks_heatmap",
      fetchedAt: NOW.toISOString(),
      symbols: ["LVS.MX", "GAP.MX", "SAP.XETRA", "AAPL.US"],
      readySymbols: ["AAPL.US", "SAP.XETRA"],
      unreadableSymbols: ["GAP.MX"],
      storeRejects: [{ symbol: "LVS.MX", field: "ValuationDCF_Upside", reason: negative.reason }],
    });
    assert.deepEqual(triageCursorSymbols(
      {
        readySymbols: ["AAPL.US", "SAP.XETRA"],
        unreadableSymbols: ["MC.PA"],
      },
      NOW
    )[0], "SAP.XETRA");
    const order = triageCursorSymbols(
      {
        readySymbols: ["AAPL.US", "SAP.XETRA"],
        unreadableSymbols: ["MC.PA"],
      },
      NOW
    );
    assert.ok(order.indexOf("SAP.XETRA") < order.indexOf("MC.PA"));
    assert.ok(order.indexOf("MC.PA") < order.indexOf("AAPL.US"));
    assert.equal(await nextFreshSymbol(store, { now: NOW }), "SAP.XETRA");
  });

  it("prepares three ready names per market, soonest open first, when every market is closed", () => {
    const weekend = new Date("2026-11-07T01:00:00.000Z");
    const queue = weekendReadyQueue(
      [
        "AAPL.US",
        "MSFT.US",
        "NVDA.US",
        "AMZN.US",
        "BHP.AU",
        "CBA.AU",
        "WBC.AU",
        "CSL.AU",
        "000270.KO",
        "SAP.XETRA",
      ],
      weekend
    );
    const au = queue.filter((symbol) => symbol.endsWith(".AU"));
    const us = queue.filter((symbol) => symbol.endsWith(".US"));
    assert.deepEqual(au, ["BHP.AU", "CBA.AU", "WBC.AU"]);
    assert.equal(us.length, 3);
    assert.ok(queue.indexOf("BHP.AU") < queue.indexOf("000270.KO"));
    assert.ok(queue.indexOf("000270.KO") < queue.indexOf("SAP.XETRA"));
    assert.ok(queue.indexOf("SAP.XETRA") < queue.indexOf("AAPL.US"));
    const closedBook = triageCursorSymbols(
      {
        readySymbols: ["AAPL.US", "BHP.AU", "000270.KO"],
        unreadableSymbols: ["GAP.MX"],
      },
      weekend
    );
    assert.deepEqual(closedBook, ["BHP.AU", "000270.KO", "AAPL.US"]);
  });

  it("promotes only a future announced earnings report date, and never ahead of an open market", () => {
    const dates = confirmedEarningsBySymbol(
      {
        earnings: [
          { code: "AAPL.US", report_date: "2026-10-30", date: "2026-09-30" },
          { code: "RELIANCE.NSE", report_date: "2026-10-28" },
        ],
      },
      NOW
    );
    assert.equal(dates["AAPL.US"], "2026-10-30");
    assert.equal(dates["RELIANCE.NSE"], undefined);
    assert.deepEqual(orderSymbolsForTrade(["RELIANCE.NSE", "AAPL.US"], NOW, dates), [
      "AAPL.US",
      "RELIANCE.NSE",
    ]);
    assert.equal(orderSymbolsForTrade(["AAPL.US", "SAP.XETRA"], NOW, dates)[0], "SAP.XETRA");
  });

  it("starts the next pass from the current clock instead of the previous screen", async () => {
    const store = createMemoryResearchStore();
    await store.saveEvidence("screen:old", {
      operation: "screen",
      tool: "screen_stocks_heatmap",
      fetchedAt: NOW.toISOString(),
      symbols: ["000776.SHE", "SAP.XETRA"],
      ranks: [
        { symbol: "000776.SHE", standing: 0.9 },
        { symbol: "SAP.XETRA", standing: 0.2 },
      ],
    });
    await store.setCursor({ nextSymbol: "000776.SHE" });
    const begun = await beginResearchPass(store, new Date(NOW.getTime() + 60 * 1000), true);
    assert.equal(begun.case, null);
    assert.equal(begun.suggestion, null);
    assert.equal(begun.screenExpired, true);
    assert.equal((await store.getCursor()).nextSymbol, null);
    await store.finishCheckpoint();
    await store.claimSymbol("000776.SHE", NOW, true);
    const dropped = await beginResearchPass(store, new Date(NOW.getTime() + 2 * 60 * 1000), true);
    assert.equal(dropped.case, null);
    assert.equal(await store.getOpenCase(), null);
    await store.openCheckpoint({ passId: "pass_empty", symbol: null });
    const resumed = await beginResearchPass(store, new Date(NOW.getTime() + 3 * 60 * 1000), true);
    assert.equal(resumed.resume, false);
    assert.equal(resumed.screenExpired, true);
  });
});

describe("tradable readiness", () => {
  const open = { known: true, isOpen: true };
  const shut = { known: true, isOpen: false };
  const unknown = { known: false, isOpen: null };
  const sessions = {
    "000776.SHE": unknown,
    "TEL.OL": shut,
    "BOAC34.SA": open,
    "FLTB.US": open,
  };
  const cashQuality = {
    ValuationDCF_Upside: 0.72,
    CashROECurrent: 0.16,
    CfoToNetIncomeCurrent: 1.2,
    FCFConversionCurrent: 1.1,
  };
  const qualified = (symbol, score, extra = {}) => ({
    symbol,
    type: "stock",
    score,
    dcfQuality: "HIGH",
    signs: cashQuality,
    cashQuality: {
      quality: "HIGH",
      cashRoe: cashQuality.CashROECurrent,
      cfoToNetIncome: cashQuality.CfoToNetIncomeCurrent,
      fcfConversion: cashQuality.FCFConversionCurrent,
      reasonCode: null,
    },
    ...extra,
  });

  it("sizes the best open seat and remembers a closed leader", () => {
    const slate = [
      { symbol: "000776.SHE", type: "stock", score: 6 },
      { symbol: "TEL.OL", type: "stock", score: 5 },
      qualified("BOAC34.SA", 4),
    ];
    const sized = readinessAfterClose({
      slate,
      screenLeader: "BOAC34.SA",
      sessionFor: (symbol) => sessions[symbol],
    });
    assert.equal(sized.mode, "size");
    assert.equal(sized.symbol, "BOAC34.SA");
    assert.equal(sized.lastOffer.status, "pending");
    assert.match(sized.nextFocus, /^READINESS BOAC34\.SA/);

    const watched = readinessAfterClose({
      slate: [{ symbol: "TEL.OL", type: "stock", score: 5 }],
      sessionFor: (symbol) => sessions[symbol],
    });
    assert.equal(watched.mode, "scan");
    assert.equal(watched.reason, "session_closed");
    assert.equal(watched.lastOffer.status, "session_closed");

    const opened = readinessAfterClose({
      slate: [qualified("TEL.OL", 5)],
      sessionFor: () => open,
      lastOffer: watched.lastOffer,
    });
    assert.equal(opened.mode, "size");
    assert.equal(opened.symbol, "TEL.OL");
    assert.equal(opened.lastOffer.status, "pending");

    const spent = settleReadinessPass({
      previousFocus: opened.nextFocus,
      lastOffer: opened.lastOffer,
      session: open,
      assessed: true,
      passFinished: true,
    });
    assert.equal(spent.status, "offered");
    const again = readinessAfterClose({
      slate: [qualified("TEL.OL", 5)],
      sessionFor: () => open,
      lastOffer: spent,
    });
    assert.equal(again.reason, "already_offered");
    assert.equal(again.mode, "scan");

    const shutDuringPass = settleReadinessPass({
      previousFocus: opened.nextFocus,
      lastOffer: opened.lastOffer,
      session: shut,
      assessed: true,
      passFinished: true,
    });
    assert.equal(shutDuringPass.status, "session_closed");

    const stalled = settleReadinessPass({
      previousFocus: sized.nextFocus,
      lastOffer: sized.lastOffer,
      session: open,
      passFinished: true,
    });
    assert.equal(stalled.status, "pending");
    assert.equal(stalled.attempts, 1);
    const spentRetry = settleReadinessPass({
      previousFocus: sized.nextFocus,
      lastOffer: stalled,
      session: open,
      passFinished: true,
    });
    assert.equal(spentRetry.status, "offered");
    const skippedOpen = settleReadinessPass({
      previousFocus: sized.nextFocus,
      lastOffer: sized.lastOffer,
      session: open,
      intentType: "skip",
      passFinished: true,
    });
    assert.equal(skippedOpen.status, "offered");
  });

  it("leaves a lone open name until it led the last screen", () => {
    const slate = [{ symbol: "FLTB.US", type: "etf", score: 0, etfLabel: "buyback" }];
    const waiting = readinessAfterClose({
      slate,
      screenLeader: "OTHER.US",
      sessionFor: (symbol) => sessions[symbol],
    });
    assert.equal(waiting.mode, "scan");
    const sized = readinessAfterClose({
      slate,
      screenLeader: "FLTB.US",
      sessionFor: (symbol) => sessions[symbol],
    });
    assert.equal(sized.mode, "size");
    assert.equal(sized.symbol, "FLTB.US");
  });

  it("offers the open name that is already ahead on stored readings", () => {
    const below = readinessAfterClose({
      slate: [
        {
          symbol: "ALK.AU",
          type: "stock",
          score: 8,
          dcfQuality: "HIGH",
          signs: {
            ValuationDCF_Upside: 0.72,
            CashROECurrent: 0.16,
            CfoToNetIncomeCurrent: 2.83,
          },
        },
        { symbol: "000776.SHE", type: "stock", score: 6 },
        { symbol: "TEL.OL", type: "stock", score: 5 },
      ],
      screenLeader: "AGL.AU",
      sessionFor: (symbol) => {
        if (symbol === "ALK.AU") return open;
        if (symbol === "TEL.OL") return shut;
        return unknown;
      },
    });
    assert.equal(below.mode, "scan");
    assert.equal(below.reason, "quality_bar");

    const sized = readinessAfterClose({
      slate: [
        qualified("ALK.AU", 8),
        { symbol: "000776.SHE", type: "stock", score: 6 },
        { symbol: "TEL.OL", type: "stock", score: 5 },
      ],
      screenLeader: "AGL.AU",
      sessionFor: (symbol) => {
        if (symbol === "ALK.AU") return open;
        if (symbol === "TEL.OL") return shut;
        return unknown;
      },
    });
    assert.equal(sized.mode, "size");
    assert.equal(sized.symbol, "ALK.AU");
  });

  it("rebuilds the session sentence from the stored symbols", () => {
    const stale =
      "Screen matched 2. Percentile order: AAPL.US 0.9, SAP.XETRA 0.4. Open now: AAPL.US. Research the first open unread name.";
    const live = refreshScreenSummary(stale, ["AAPL.US", "SAP.XETRA"], NOW);
    assert.match(live, /Percentile order: AAPL\.US 0\.9, SAP\.XETRA 0\.4/);
    assert.match(live, /Quick pass over open markets: XETRA 1/);
    assert.match(live, /Research SAP\.XETRA first/);
    const byDcf = orderedScreenSymbols({
      ranks: [
        { symbol: "BLEND.US", standing: 0.9, dcf: null },
        { symbol: "DCF.US", standing: 0.2, dcf: 0.8 },
      ],
    });
    assert.deepEqual(byDcf, ["BLEND.US", "DCF.US"]);
  });

  it("keeps a later open market in the book when the top rank is closed", () => {
    const evidence = evidenceFromToolResult("screen_stocks_heatmap", {
      matchedCountAfterFilter: 3,
      companies: [{ symbol: "AAPL.US", opportunityScore: 0.9 }],
      rankOrder: [
        { symbol: "AAPL.US", standing: 0.9 },
        { symbol: "BHP.AU", standing: 0.4 },
        { symbol: "SAP.XETRA", standing: 0.2 },
      ],
    });
    assert.deepEqual(evidence.symbols, ["AAPL.US", "BHP.AU", "SAP.XETRA"]);
    const receipt = receiptBody({ ...evidence, fingerprint: "screen:book" }, false, NOW);
    assert.match(receipt.summary, /Quick pass over open markets: XETRA 1/);
    assert.match(receipt.summary, /Research SAP\.XETRA first/);
    assert.equal(receipt.symbols[0], "SAP.XETRA");
    assert.equal(
      fingerprint("screen_stocks_heatmap", {
        viewId: "top-triage-6m",
        includeCountryIsos: ["AU"],
      }),
      fingerprint("screen_stocks_heatmap", { viewId: "top-triage-6m", includeCountryIsos: ["KR"] })
    );
    assert.notEqual(
      fingerprint("screen_stocks_heatmap", { includeCountryIsos: ["AU"] }),
      fingerprint("screen_stocks_heatmap", { includeCountryIsos: ["KR"] })
    );
  });

  it("ranks a broad stored book above a lone DCF and a short window above a long one", () => {
    assert.ok(agentMetricWeight("PriceChange1M") > agentMetricWeight("PriceChange1Y"));
    assert.ok(agentMetricWeight("PriceChange1Y") > agentMetricWeight("DistanceFrom5YLow"));
    assert.ok(agentMetricWeight("DividendYield3M") > agentMetricWeight("FCFMarginCurrent"));
    assert.equal(agentMetricWeight("EBITDACurrent"), 0);

    const ids = ["ValuationDCF_Upside", "FCFYieldCurrent", "DividendYield3M", "PriceChange1M"];
    const broad = scoreStoredMetrics(
      {
        percentiles: {
          FCFYieldCurrent: 0.8,
          DividendYield3M: 0.8,
          PriceChange1M: 0.8,
        },
      },
      ids
    );
    const dcfOnly = scoreStoredMetrics(
      { percentiles: { ValuationDCF_Upside: 0.99 } },
      ids
    );
    assert.ok(broad.score > dcfOnly.score);
    assert.ok(broad.coverage > dcfOnly.coverage);
  });

  it("files an open-market ticket only for a named zero", () => {
    const empty = openMarketScreenProblems({
      name: "screen_stocks_heatmap",
      ok: true,
      summary:
        "Screen matched 0. No market on this list is open. Deep-dive the next closed name so the case is ready when that market opens. A buy waits.",
    });
    assert.equal(empty.problems.length, 0);
    assert.equal(empty.present.length, 0);

    const mexico = openMarketScreenProblems({
      name: "screen_stocks_heatmap",
      ok: true,
      summary: "Quick pass over open markets: MX 20. Research MEGACPO.MX first.",
    });
    assert.equal(mexico.problems.length, 0);
    assert.deepEqual(mexico.present, ["MX:screen:screen.openMarket"]);

    const mixed = openMarketScreenProblems({
      name: "screen_stocks_heatmap",
      ok: true,
      summary: "Quick pass over open markets: LS 2, US 0. Research JMT.LS first.",
    });
    assert.deepEqual(mixed.present, ["LS:screen:screen.openMarket"]);
    assert.equal(mixed.problems.length, 1);
    assert.equal(mixed.problems[0].id, "US:screen:screen.openMarket");
    assert.equal(mixed.problems[0].reasonCode, "OPEN_MARKET_THIN");
  });

  it("a kept slice in the same pass resolves a thin open market", () => {
    const collected = collectDecisionProblems({
      toolCalls: [
        {
          name: "screen_stocks_heatmap",
          ok: true,
          summary: "Quick pass over open markets: US 0. Research X.US first.",
        },
        {
          name: "screen_stocks_heatmap",
          ok: true,
          summary: "Quick pass over open markets: US 19. Research Y.US first.",
        },
      ],
    });
    assert.equal(
      collected.incoming.some((row) => row.symbol === "US"),
      false
    );
    const merged = mergeDecisionProblems(
      [
        {
          id: "US:screen:screen.openMarket",
          symbol: "US",
          decision: "screen",
          path: "screen.openMarket",
          kind: "absent",
          resolvedAt: null,
          at: "2026-11-09T00:00:00.000Z",
          seen: 1,
        },
      ],
      collected,
      "2026-11-09T16:00:00.000Z"
    );
    const us = merged.find((row) => row.id === "US:screen:screen.openMarket");
    assert.equal(us.resolvedAt, "2026-11-09T16:00:00.000Z");
  });

  it("records a missing cash reading on the seat", () => {
    const collected = collectDecisionProblems({
      opportunities: [
        {
          symbol: "000270.KO",
          type: "stock",
          dcfQuality: "HIGH",
          cashQuality: {
            quality: "HIGH",
            cashRoe: 0.08,
            cfoToNetIncome: 1.5,
            fcfConversion: null,
            reasonCode: null,
          },
          signs: {
            ValuationDCF_Upside: 1.9,
            CashROECurrent: 0.08,
            CfoToNetIncomeCurrent: 1.5,
          },
        },
      ],
    });
    const row = collected.incoming.find((item) => item.symbol === "000270.KO");
    assert.equal(row.path, "seat.signs.FCFConversionCurrent");
    assert.equal(row.job, "opportunitySlate");
    assert.equal(row.problem.includes("metrics.FCFConversionCurrent"), false);
  });

  it("keeps Shenzhen on its own exchange code", () => {
    assert.equal(exchangeLabel("SHE").exchange, "SHE");
    assert.equal(exchangeLabel("SHG").exchange, "SHG");
    assert.notEqual(exchangeLabel("SHE").exchange, exchangeLabel("SHG").exchange);
    assert.equal(exchangeLabel("T").exchange, "TSE");
    assert.equal(exchangeLabel("HK").region, "Hong Kong");
    assert.equal(exchangeLabel("HK").continent, "Asia");
    assert.equal(exchangeLabel("US").continent, "Americas");
  });

  it("never coerces null heatmap metrics or null DCF upside into zero", async () => {
    assert.equal(finiteReading(null), null);
    assert.equal(finiteReading(""), null);
    assert.equal(finiteReading(false), null);
    assert.equal(finiteReading(0), 0);

    const nullCash = classifyHeatmapCompany({
      symbol: "001045.KO",
      dcfQuality: "HIGH",
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.32,
        cfoToNetIncome: null,
        fcfConversion: 11.27,
        reasonCode: null,
      },
      raw: {
        ValuationDCF_Upside: 5.0,
        CashROECurrent: 0.32,
        CfoToNetIncomeCurrent: null,
        FCFConversionCurrent: 11.27,
      },
    });
    assert.equal(nullCash.bucket, "unreadable");
    assert.equal(nullCash.field, "CfoToNetIncomeCurrent");

    const nullUpside = classifyHeatmapCompany({
      symbol: "NULLDCF.US",
      dcfQuality: "HIGH",
      raw: {
        ValuationDCF_Upside: null,
        CashROECurrent: 0.2,
        CfoToNetIncomeCurrent: 1.5,
        FCFConversionCurrent: 1.2,
      },
    });
    assert.equal(nullUpside.bucket, "unreadable");
    assert.equal(nullUpside.field, "ValuationDCF_Upside");

    let placed = false;
    const buyRes = await executeOpenMarketBuy({
      now: NOW,
      allowOrderPlacement: true,
      row: {
        symbol: "SAP.XETRA",
        type: "stock",
        dcfQuality: "HIGH",
        decisionInputs: { isin: "DE0007164600", marketCapUsd: 2_000_000_000 },
        signs: {
          ValuationDCF_Upside: 0.8,
          CashROECurrent: 0.2,
          CfoToNetIncomeCurrent: 1.4,
          FCFConversionCurrent: 1.1,
        },
      },
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "SAP.XETRA",
              metrics: {
                ValuationDCF_Upside: 0.8,
                CashROECurrent: 0.2,
                CfoToNetIncomeCurrent: 1.4,
                FCFConversionCurrent: 1.1,
                valuationDCF: {
                  quality: "HIGH",
                  fairValue: 250,
                  currentPrice: null,
                  upsidePct: null,
                },
                cashQuality: {
                  quality: "HIGH",
                  cashRoe: 0.2,
                  cfoToNetIncome: 1.4,
                  fcfConversion: 1.1,
                  reasonCode: null,
                },
              },
            },
          ],
        }),
      },
      broker: {
        kind: "paper-local",
        placeOrder: async () => {
          placed = true;
          return { status: "filled" };
        },
      },
    });
    assert.equal(placed, false);
    assert.equal(buyRes.reason, "no_stored_price");
  });

  it("supplements open markets with ready ranked names first and unifies walk order", () => {
    const rawPool = [
      {
        symbol: "BAD.XETRA",
        dcfQuality: "LOW",
        opportunityScore: 0.99,
        raw: {
          ValuationDCF_Upside: 1.2,
          CashROECurrent: 0.2,
          CfoToNetIncomeCurrent: 1.1,
          FCFConversionCurrent: 1.1,
        },
      },
      {
        symbol: "UNREAD.XETRA",
        dcfQuality: "HIGH",
        opportunityScore: 0.92,
        raw: {
          ValuationDCF_Upside: 0.9,
          CashROECurrent: 0.2,
          CfoToNetIncomeCurrent: null,
          FCFConversionCurrent: 1.1,
        },
      },
      {
        symbol: "READY.XETRA",
        dcfQuality: "HIGH",
        opportunityScore: 0.75,
        raw: {
          ValuationDCF_Upside: 0.85,
          CashROECurrent: 0.22,
          CfoToNetIncomeCurrent: 1.3,
          FCFConversionCurrent: 1.1,
        },
      },
    ];
    const extras = supplementOpenMarkets(rawPool, [], NOW);
    assert.equal(extras[0].symbol, "READY.XETRA");
    assert.equal(
      extras.some((c) => c.symbol === "BAD.XETRA"),
      false
    );

    const openScreen = {
      symbols: ["CLOSED.US", "UNREAD.XETRA", "BAD.XETRA"],
      readySymbols: ["CLOSED.US"],
      unreadableSymbols: ["UNREAD.XETRA"],
      storeRejects: [{ symbol: "BAD.XETRA", field: "valuationDCF.quality", reason: "LOW" }],
    };
    assert.deepEqual(screenWalkSymbols(openScreen, NOW), ["UNREAD.XETRA"]);

    const weekend = new Date("2026-11-07T01:00:00.000Z");
    const weekendScreen = {
      symbols: ["AAPL.US", "BHP.AU", "000270.KO", "GAP.MX"],
      readySymbols: ["AAPL.US", "BHP.AU", "000270.KO"],
      unreadableSymbols: ["GAP.MX"],
    };
    assert.deepEqual(screenWalkSymbols(weekendScreen, weekend), [
      "BHP.AU",
      "000270.KO",
      "AAPL.US",
    ]);
    const weekendBody = receiptBody(
      {
        operation: "screen",
        tool: "screen_stocks_heatmap",
        summary: "Screen matched 4.",
        ...weekendScreen,
      },
      false,
      weekend
    );
    assert.equal(weekendBody.symbols[0], "BHP.AU");
    assert.match(weekendBody.summary, /Research BHP\.AU first/);
  });

  it("protects buy-bar-clearing seats, evicts rejected names mid-loop, and filters openMarketBuyPlan", async () => {
    const clearingRow = (symbol, upside) => ({
      symbol,
      type: "stock",
      dcfQuality: "HIGH",
      upsidePct: upside,
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.18,
        cfoToNetIncome: 1.6,
        fcfConversion: 1.2,
        reasonCode: null,
      },
      signs: {
        ValuationDCF_Upside: upside,
        CashROECurrent: 0.18,
        CfoToNetIncomeCurrent: 1.6,
        FCFConversionCurrent: 1.2,
        "sector:PriceToEarningsCurrent": 0.2,
      },
    });
    const initial = keepBestOpportunities(
      [],
      [
        clearingRow("S1.KO", 1.1),
        clearingRow("S2.KO", 1.2),
        clearingRow("S3.KO", 1.3),
        clearingRow("S4.KO", 1.4),
        clearingRow("S5.KO", 1.5),
        clearingRow("S6.KO", 1.55),
        clearingRow("S7.KO", 1.6),
        clearingRow("S8.KO", 1.65),
      ]
    ).opportunities;
    assert.equal(initial.length, POOL_SIZE);

    const unbuyable = {
      symbol: "BMWM5N.MX",
      type: "stock",
      dcfQuality: "HIGH",
      upsidePct: 0.02,
      signs: {
        ValuationDCF_Upside: 0.02,
        CashROECurrent: -0.03,
        CfoToNetIncomeCurrent: 1.6,
        FCFConversionCurrent: -0.51,
        "sector:PriceToEarningsCurrent": 0.99,
        "sector:EBITDACurrent": 0.99,
      },
    };
    const afterUnbuyable = keepBestOpportunities(initial, [unbuyable]).opportunities;
    assert.equal(
      afterUnbuyable.some((r) => r.symbol === "BMWM5N.MX"),
      false
    );

    const plan = openMarketBuyPlan([clearingRow("SAP.XETRA", 0.9), unbuyable], NOW);
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["SAP.XETRA"]
    );
    assert.equal(
      plan.waiting.some((item) => item.symbol === "BMWM5N.MX"),
      false
    );

    const store = createMemoryResearchStore();
    await store.claimSymbol("SAP.XETRA", NOW);
    await store.saveCase({
      ...(await store.getOpenCase()),
      callsUsed: 1,
      findings: {
        dcf: { status: "OBSERVED", quality: "HIGH", value: 0.85 },
        CashROECurrent: { status: "OBSERVED", value: 0.21 },
        CfoToNetIncomeCurrent: { status: "OBSERVED", value: 1.5 },
        FCFConversionCurrent: { status: "OBSERVED", value: 1.2 },
      },
    });
    let liveBoard = [{ ...unbuyable, symbol: "OLD.XETRA" }];
    const closeTool = createCloseResearchCaseTool();
    await assert.rejects(
      () => closeTool.execute({ outcome: "REJECTED", reason: "No store" }, {}),
      /no_research_store/
    );
    const context = {
      researchStore: store,
      tablePeers: liveBoard,
      onCaseClosed: async (closed) => {
        const incoming = caseToOpportunity(closed);
        liveBoard = keepBestOpportunities(liveBoard, incoming ? [incoming] : []).opportunities;
        return liveBoard;
      },
    };
    const gapSentence =
      "Gaps: DCF upside sector percentile; DCF upside industry percentile; Lynch upside raw; EBITDA raw; net debt/EBITDA raw; debt/equity raw; P/E raw. Still ranks.";
    await closeTool.execute({ outcome: "QUALIFIED", reason: gapSentence }, context);
    assert.equal(liveBoard[0].symbol, "SAP.XETRA");

    await store.claimSymbol("OLD.XETRA", NOW);
    await store.saveCase({
      ...(await store.getOpenCase()),
      callsUsed: 1,
      findings: { dcf: { status: "NOT_APPLICABLE", quality: "N/A", reason: "NEG_FCF" } },
    });
    await closeTool.execute(
      {
        outcome: "REJECTED",
        reason:
          "Gaps: DCF upside not applicable; Lynch upside raw; EBITDA raw; net debt/EBITDA raw; debt/equity raw; P/E raw. Rejected.",
      },
      context
    );
    assert.equal(
      liveBoard.some((r) => r.symbol === "OLD.XETRA"),
      false
    );
  });

  it("ignores static playbook instructions in isDecisionPrompt and trims seated essays in WORKING MEMORY", () => {
    const scanTurnWithPlaybook = [
      "Tuesday, Nov 10, 2026, 8:00 PM CST",
      "The previous screen expired. Screen an open market again.",
      "Goal: find a stock or ETF opportunity to make money at medium risk and high probability.",
      "Call close_research_case with QUALIFIED. Compare with one name. Call assess_trade_decision.",
    ].join("\n");
    assert.equal(isDecisionPrompt(scanTurnWithPlaybook), false);

    const activeCloseTurn = [
      "ACTIVE CASE: SAP.XETRA\nRequired next action: close_research_case for SAP.XETRA.",
      "Goal: find a stock or ETF opportunity to make money at medium risk.",
    ].join("\n");
    assert.equal(isDecisionPrompt(activeCloseTurn), true);

    const promptJson = JSON.parse(
      formatMemoryForPrompt({
        nextFocus: "Screen open markets",
        investigating: "000270.KO",
        cycleCount: 3,
        trail: [{ tool: "screen_stocks_heatmap", symbol: null, viewId: "top-triage-6m", ok: true }],
        lastActions: [{ type: "skip", symbol: "000270.KO", oneLiner: "still screening" }],
        halt: { active: false, reason: "none", until: null },
        droppedOpportunity: {
          symbol: "OLD.US",
          oneLiner: "1. Very long 39-round comparison essay that should stay out of compact memory.",
        },
        opportunities: [
          {
            symbol: "000270.KO",
            type: "stock",
            score: 10,
            dcfQuality: "HIGH",
            oneLiner: "Korean automaker clearing bar",
            signs: {
              ValuationDCF_Upside: 1.9,
              CashROECurrent: 0.09,
              CfoToNetIncomeCurrent: 1.5,
              FCFConversionCurrent: 0.8,
            },
          },
        ],
        openPositions: [{ symbol: "AAPL.US", qty: 1 }],
        lessons: ["NVDA.US should not appear in control JSON"],
        avoidSymbols: [{ symbol: "BAD.US", until: null, reason: "loss" }],
      })
    );
    assert.equal(promptJson.next_question, "Screen open markets");
    assert.equal(promptJson.cycle_count, 3);
    assert.equal(promptJson.dropped_seat, "OLD.US");
    assert.equal(promptJson.investigating, undefined);
    assert.equal(promptJson.trail, undefined);
    assert.equal(promptJson.opportunities, undefined);
    assert.equal(promptJson.openPositions, undefined);
    assert.equal(promptJson.avoidSymbols, undefined);
    assert.equal(promptJson.lessons[0].text, "NVDA.US should not appear in control JSON");
    assert.equal(promptJson.last_5_actions[0].symbol, "000270.KO");
  });

  it("formats metric-backed theses, ranks open-market buys by conviction while skipping held names, and exits broken holdings", async () => {
    const strong = {
      symbol: "SAP.XETRA",
      type: "stock",
      dcfQuality: "HIGH",
      upsidePct: 1.4,
      oneLiner: "Enterprise cloud cash compounder. Gaps: Lynch upside raw.",
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.24,
        cfoToNetIncome: 1.8,
        fcfConversion: 1.3,
        reasonCode: null,
      },
      signs: {
        ValuationDCF_Upside: 1.4,
        CashROECurrent: 0.24,
        CfoToNetIncomeCurrent: 1.8,
        FCFConversionCurrent: 1.3,
        PriceToEarningsCurrent: 14.2,
        "sector:ValuationDCF_Upside": 0.96,
        "sector:PriceToEarningsCurrent": 0.12,
        "sector:CashROECurrent": 0.91,
      },
    };
    const modest = {
      symbol: "MC.PA",
      type: "stock",
      dcfQuality: "HIGH",
      upsidePct: 0.55,
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.06,
        cfoToNetIncome: 1.05,
        fcfConversion: 0.52,
        reasonCode: null,
      },
      signs: {
        ValuationDCF_Upside: 0.55,
        CashROECurrent: 0.06,
        CfoToNetIncomeCurrent: 1.05,
        FCFConversionCurrent: 0.52,
        "sector:ValuationDCF_Upside": 0.6,
        "sector:PriceToEarningsCurrent": 0.55,
      },
    };

    const thesisLine = formatOpportunityThesis(strong);
    assert.match(thesisLine, /DCF HIGH \+140%/);
    assert.match(thesisLine, /CashROE \+24%/);
    assert.match(thesisLine, /Buy bar CLEARS/);
    assert.match(thesisLine, /Enterprise cloud cash compounder/);
    assert.doesNotMatch(thesisLine, /Gaps:/);
    assert.ok(opportunityConviction(strong) > opportunityConviction(modest));

    const receipt = formatCaseReceipt({
      symbol: "SAP.XETRA",
      status: "OPEN",
      findings: {
        dcf: { status: "OBSERVED", quality: "HIGH", value: 1.4 },
        cashQuality: {
          status: "OBSERVED",
          quality: "HIGH",
          cashRoe: 0.24,
          cfoToNetIncome: 1.8,
          fcfConversion: 1.3,
          reasonCode: null,
        },
        CashROECurrent: { status: "OBSERVED", value: 0.24 },
        CfoToNetIncomeCurrent: { status: "OBSERVED", value: 1.8 },
        FCFConversionCurrent: { status: "OBSERVED", value: 1.3 },
      },
    });
    assert.match(receipt, /- Buy bar: CLEARS/);

    // Strongest bank seat leads due order; the soonest close only breaks a tie. Held symbols are skipped.
    const plan = openMarketBuyPlan(
      [
        { ...modest, score: 5 },
        { ...strong, score: 1 },
      ],
      NOW,
      { heldSymbols: [] }
    );
    assert.deepEqual(
      plan.due.map((r) => r.symbol),
      ["SAP.XETRA", "MC.PA"]
    );
    const planWithHeld = openMarketBuyPlan([strong, modest], NOW, {
      heldSymbols: ["SAP.XETRA"],
    });
    assert.deepEqual(
      planWithHeld.due.map((r) => r.symbol),
      ["MC.PA"]
    );

    // Account summary failure never invents $100,000 equity
    const failedAcct = await executeOpenMarketBuy({
      now: NOW,
      allowOrderPlacement: true,
      row: { ...strong, decisionInputs: { isin: "DE0007164600", marketCapUsd: 2_000_000_000 } },
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "SAP.XETRA",
              metrics: {
                ...strong.signs,
                valuationDCF: { quality: "HIGH", fairValue: 240, currentPrice: 100, upsidePct: 1.4 },
              },
            },
          ],
        }),
      },
      broker: {
        kind: "ibkr-paper",
        getAccountSummary: async () => {
          throw new Error("IBKR 401");
        },
        getPositions: async () => [],
        placeOrder: async () => ({ status: "filled" }),
      },
    });
    assert.equal(failedAcct.placed, false);
    assert.equal(failedAcct.reason, "account_unavailable");

    // Broken holding (DCF upside flipped negative) triggers risk-gated SELL LMT exit and invalidates thesis
    const sellOrders = [];
    const savedTheses = [];
    const sellRes = await executeOpenMarketSell({
      now: NOW,
      allowOrderPlacement: true,
      position: { buydySymbol: "SAP.XETRA", quantity: 12, avgCostPrice: 100 },
      thesis: { payload: { status: "open", dcfQuality: "HIGH", upsidePct: 0.8, plannedStopLoss: 92 } },
      riskLimits: { requireStopLoss: true, requireThesis: true, maxNotionalUsd: 500 },
      saveThesis: async (t) => savedTheses.push(t),
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "SAP.XETRA",
              metrics: {
                CashROECurrent: 0.12,
                CfoToNetIncomeCurrent: 1.2,
                FCFConversionCurrent: 0.9,
                valuationDCF: {
                  quality: "HIGH",
                  fairValue: 110,
                  currentPrice: 125,
                  upsidePct: -0.12,
                },
              },
            },
          ],
        }),
      },
      broker: {
        kind: "paper-local",
        getAccountSummary: async () => ({ cash: 90_000, netLiquidationUsd: 91_500 }),
        getPositions: async () => [{ buydySymbol: "SAP.XETRA", quantity: 12, marketValue: 1500 }],
        listOpenOrders: async () => [],
        placeOrder: async (ord) => {
          sellOrders.push(ord);
          return { status: "filled", orderId: "sell_1" };
        },
      },
    });
    assert.equal(sellRes.placed, true);
    assert.equal(sellOrders.length, 1);
    assert.equal(sellOrders[0].side, "SELL");
    assert.equal(sellOrders[0].quantity, 12);
    assert.equal(sellOrders[0].stopLossPrice, null);
    assert.match(sellOrders[0].thesis, /DCF upside -12%/);
    assert.equal(savedTheses[0].status, "invalidated");

    // Non-USD technicals (KRW/CNY) normalize via stored metadata.fxRate into USD so KRW prices never masquerade as USD notional
    const krwPrice = extractStoredCompanyPrice({
      listing: { currency: "KRW" },
      technicals: { "52WeekLow": 87900, "52WeekHigh": 203563, "50DayMA": 114658 },
      metrics: {
        valuationDCF: {
          fairValue: 37.39,
          upsidePct: 1.9449,
          quality: "HIGH",
          currentPrice: null,
          metadata: { currency: "USD", priceCurrency: "KRW", fxRate: 0.0007477865 },
        },
      },
    });
    assert.equal(krwPrice.limitPrice, 85.74);

    const cadPrice = extractStoredCompanyPrice({
      listing: { currency: "CAD" },
      exchangeInfo: { fxToUsd: 0.6998390555381775 },
      technicals: { "52WeekLow": 8.2705, "52WeekHigh": 15.0945, "50DayMA": 9.0112 },
      metrics: {
        valuationDCF: {
          fairValue: 57.46,
          upsidePct: 5,
          metadata: {
            currency: "USD",
            priceCurrency: "CAD",
            statementCurrency: "USD",
            fxRate: 1,
          },
        },
      },
    });
    assert.equal(cadPrice.nativeLimitPrice, 9.0112);
    assert.equal(cadPrice.limitPrice, 6.31);
  });
});
