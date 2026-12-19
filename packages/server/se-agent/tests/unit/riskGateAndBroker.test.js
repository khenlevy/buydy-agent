import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveSystemStockHeatmapViewId } from "@buydy/iso-business-types";
import {
  assertBrokerTenantAccess,
  clampUserRiskLimitsToCeiling,
  computeDeterministicTradeSizing,
  computePortfolioBudget,
  createAgentExecutionContext,
  createLocalFilePaperBrokerAdapter,
  evaluateOrderRisk,
  filterHeatmapCompaniesForAgent,
  resolveAgentLlmClient,
} from "../../src/index.js";

describe("@buydy/se-agent riskGate, multi-tenant context, LLM router, view filtering, and trade sizing", () => {
  it("evaluates order risk rules including slippage collar and stop-loss direction", () => {
    const valid = evaluateOrderRisk(
      {
        buydySymbol: "AAPL.US",
        side: "BUY",
        orderType: "LMT",
        quantity: 10,
        limitPrice: 150,
        stopLossPrice: 138,
        referencePrice: 149,
        thesis: "Strong FCF and DCF upside",
      },
      {
        maxNotionalUsd: 5000,
        requireStopLoss: true,
        requireThesis: true,
        maxLimitPriceSlippagePct: 2,
      }
    );
    assert.equal(valid.allowed, true);
    assert.equal(valid.notionalUsd, 1500);

    const badStop = evaluateOrderRisk(
      {
        buydySymbol: "AAPL.US",
        side: "BUY",
        orderType: "LMT",
        quantity: 10,
        limitPrice: 150,
        stopLossPrice: 155,
      },
      { requireStopLoss: true }
    );
    assert.equal(badStop.allowed, false);
    assert.ok(badStop.reasons.includes("stop_loss_must_be_below_buy_limit"));
  });

  it("resolves system heatmap view slugs and filters candidate pools accurately", () => {
    assert.equal(
      resolveSystemStockHeatmapViewId("top-triage-6m"),
      "__system:stock-heatmap-top-triage-6m__"
    );
    assert.equal(
      resolveSystemStockHeatmapViewId("ex-us-banks"),
      "__system:stock-heatmap-ex-us-banks__"
    );

    const filtered = filterHeatmapCompaniesForAgent(
      [
        {
          symbol: "AAA.OL",
          sector: "Financial Services",
          countryISO: "NO",
          raw: { ValuationDCF_Upside: 0.75, PriceChange1Y: -0.2 },
        },
        {
          symbol: "BBB.US",
          sector: "Financial Services",
          countryISO: "US",
          raw: { ValuationDCF_Upside: 0.85, PriceChange1Y: -0.15 },
        },
        {
          symbol: "CCC.OL",
          sector: "Financial Services",
          countryISO: "NO",
          raw: { ValuationDCF_Upside: 0.1, PriceChange1Y: -0.2 },
        },
      ],
      {
        excludeListingExchanges: ["US"],
        priceRangeFilters: { "1Y": [-100, 0] },
        filters: [{ field: "ValuationDCF_Upside", op: "gte", value: 0.5 }],
      }
    );

    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].symbol, "AAA.OL");
  });

  it("computes deterministic trade sizing, stop-loss, take-profit, and R:R ratio", () => {
    const sized = computeDeterministicTradeSizing(
      {
        buydySymbol: "TEL.OL",
        side: "BUY",
        limitPrice: 100,
        fairValue: 135,
        stopLossPct: 7,
        maxRiskPctOfEquity: 1.0,
        maxPositionWeightPct: 5.0,
        thesis: "DCF upside + dividend yield",
      },
      { cash: 100_000, netLiquidationUsd: 100_000 },
      [],
      { maxNotionalUsd: 10_000 }
    );

    assert.equal(sized.sizing.stopLossPrice, 93);
    assert.equal(sized.sizing.takeProfitPrice, 135);
    assert.equal(sized.sizing.recommendedQuantity, 50); // 5% tranche ($5,000 / $100); 1% stop-risk does not cut it
    assert.equal(sized.sizing.notionalUsd, 5000);
    assert.equal(sized.sizing.rewardToRiskRatio, 5);
    assert.equal(sized.riskGateCheck.allowed, true);
  });

  it("clamps user risk limits so users can tighten but never exceed platform ceiling", () => {
    const clamped = clampUserRiskLimitsToCeiling(
      {
        maxNotionalUsd: 99_999,
        maxPositionWeightPct: 5,
        allowedExchanges: ["US", "OL", "HK"],
      },
      {
        maxNotionalUsd: 10_000,
        maxPositionWeightPct: 20,
        allowedExchanges: ["US", "OL"],
        requireStopLoss: true,
      }
    );
    assert.equal(clamped.maxNotionalUsd, 10_000);
    assert.equal(clamped.maxPositionWeightPct, 5);
    assert.equal(clamped.requireStopLoss, true);
    assert.deepEqual(clamped.allowedExchanges, ["US", "OL"]);
  });

  it("enforces tenant isolation across paper broker instances and assertBrokerTenantAccess", async () => {
    const brokerAlice = createLocalFilePaperBrokerAdapter({
      userId: "user_alice",
      startingCashUsd: 50_000,
      riskLimits: { maxNotionalUsd: 5_000 },
    });
    const brokerBob = createLocalFilePaperBrokerAdapter({
      userId: "user_bob",
      startingCashUsd: 50_000,
      riskLimits: { maxNotionalUsd: 5_000 },
    });

    await brokerAlice.placeOrder({
      buydySymbol: "TEL.OL",
      side: "BUY",
      orderType: "LMT",
      quantity: 20,
      limitPrice: 120,
      stopLossPrice: 110,
      thesis: "Dividend yield + Nordic telecom stability",
    });

    const alicePositions = await brokerAlice.getPositions();
    const bobPositions = await brokerBob.getPositions();
    assert.equal(alicePositions.length, 1);
    assert.equal(bobPositions.length, 0);

    const ctxBob = createAgentExecutionContext({
      principal: { sub: "user_bob", role: "analyst" },
    });
    assert.throws(
      () => assertBrokerTenantAccess(brokerAlice, ctxBob),
      /ERR_BROKER_TENANT_MISMATCH|Tenant isolation violation/
    );
  });

  it("resolves Ollama client and blocks cloud fallback when privacyMode=strict-local", () => {
    const client = resolveAgentLlmClient({
      AGENT_LLM_PROVIDER: "ollama",
      OLLAMA_MODEL: "qwen3.5:9b",
      OLLAMA_BASE_URL: "http://127.0.0.1:11434",
    });
    assert.equal(client.provider, "ollama");
    assert.equal(client.model, "qwen3.5:9b");
    assert.equal(client.privacyMode, "strict-local");

    assert.throws(
      () =>
        resolveAgentLlmClient({
          AGENT_LLM_PROVIDER: "anthropic",
          ANTHROPIC_API_KEY: "sk-ant-test",
          AGENT_LLM_PRIVACY_MODE: "strict-local",
        }),
      /LLM_CLOUD_BLOCKED_BY_PRIVACY_MODE|Privacy gate blocked/
    );
  });

  it("tracks remaining deployable budget after held positions + working buys and sizes long-only SELL exits safely", () => {
    const account = { cash: 80_500, netLiquidationUsd: 100_000 };
    const positions = [{ buydySymbol: "000270.KO", quantity: 100, marketValue: 19_000 }];
    const openOrders = [{ buydySymbol: "SAP.XETRA", side: "BUY", quantity: 2, limitPrice: 100 }];
    const limits = {
      reservedCashPct: 80,
      maxOpenPositions: 5,
      maxNotionalUsd: 5_000,
      requireStopLoss: true,
      requireThesis: true,
    };

    const budget = computePortfolioBudget({ account, positions, openOrders, riskLimits: limits });
    assert.equal(budget.deployedUsd, 19_000);
    assert.equal(budget.workingBuyUsd, 200);
    assert.equal(budget.remainingDeployableUsd, 800);
    assert.equal(budget.positionSlotsRemaining, 3);

    const buySized = computeDeterministicTradeSizing(
      { buydySymbol: "TEL.OL", side: "BUY", limitPrice: 100, fairValue: 150, thesis: "DCF HIGH" },
      account,
      positions,
      limits,
      openOrders
    );
    assert.equal(buySized.sizing.recommendedQuantity, 8);
    assert.equal(buySized.sizing.notionalUsd, 800);
    assert.equal(buySized.riskGateCheck.allowed, true);

    const fullPositions = [
      ...positions,
      { buydySymbol: "A.US", quantity: 1, marketValue: 1000 },
    ];
    const exhausted = computeDeterministicTradeSizing(
      { buydySymbol: "TEL.OL", side: "BUY", limitPrice: 100, thesis: "DCF HIGH" },
      account,
      fullPositions,
      limits,
      openOrders
    );
    assert.equal(exhausted.sizing.recommendedQuantity, 0);
    assert.equal(exhausted.riskGateCheck.allowed, false);

    // Selling a large winning position ($19,000 > maxNotionalUsd $5,000) with requireStopLoss=true succeeds cleanly without short brackets
    const sellSized = computeDeterministicTradeSizing(
      { buydySymbol: "000270.KO", side: "SELL", limitPrice: 190, thesis: "DCF flipped negative" },
      account,
      positions,
      limits,
      openOrders
    );
    assert.equal(sellSized.sizing.recommendedQuantity, 100);
    assert.equal(sellSized.readyOrderPayload.stopLossPrice, null);
    assert.equal(sellSized.readyOrderPayload.takeProfitPrice, null);
    assert.equal(sellSized.riskGateCheck.allowed, true);

    const trimHalf = computeDeterministicTradeSizing(
      { buydySymbol: "000270.KO", side: "SELL", limitPrice: 190, trimPct: 50, thesis: "Trim half" },
      account,
      positions,
      limits
    );
    assert.equal(trimHalf.sizing.recommendedQuantity, 50);

    const nakedShort = evaluateOrderRisk(
      { buydySymbol: "NVDA.US", side: "SELL", orderType: "LMT", quantity: 5, limitPrice: 120, thesis: "Short" },
      { ...limits, positions }
    );
    assert.equal(nakedShort.allowed, false);
    assert.ok(nakedShort.reasons.includes("position_not_held"));
  });
});
