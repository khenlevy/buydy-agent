import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeVerifiedClosePnl } from "../../src/execution/createPaperBrokerAdapter.js";
import { evaluateEntryDecision } from "../../src/decisions/evaluateEntryDecision.js";
import { mergeTraderMemory, emptyTraderMemory } from "../../src/journal/agentTraderMemory.js";
import {
  DEFAULT_VIEW_ID,
  buildTraderCyclePolicy,
  emptyTraderPolicy,
  filterAvoidedHeatmapCompanies,
  resolveHeatmapViewId,
  reviewPolicyProposal,
  updateTraderPolicy,
} from "../../src/policy/updateTraderPolicy.js";

function lossOutcome(i, extra = {}) {
  return {
    symbol: `T${i}.US`,
    realizedPnlUsd: -10,
    viewId: "top-triage-6m",
    reasonCodes: ["filing_event_window"],
    ...extra,
  };
}

describe("updateTraderPolicy", () => {
  it("ignores null P&L when counting n", () => {
    const { policy } = updateTraderPolicy(emptyTraderPolicy(), [
      { symbol: "AAPL.US", realizedPnlUsd: null, reasonCodes: ["filing_event_window"], viewId: "top-triage-6m" },
      { symbol: "AAPL.US", reasonCodes: ["filing_event_window"], viewId: "top-triage-6m" },
    ]);
    assert.equal(policy.rules.length, 0);
    assert.equal(policy.nextViewId, DEFAULT_VIEW_ID);
  });

  it("promotes a skip rule after 8 verified losses", () => {
    const { policy, avoidSymbols } = updateTraderPolicy(
      emptyTraderPolicy(),
      Array.from({ length: 8 }, (_, i) => lossOutcome(i))
    );
    const rule = policy.rules.find((row) => row.if.reasonCode === "filing_event_window");
    assert.equal(rule.status, "live");
    assert.equal(rule.then, "skip");
    assert.equal(rule.n, 8);
    assert.ok(rule.expectancyUsd < 0);
    assert.equal(avoidSymbols[0].reason, "verified_loss");
    assert.ok(String(avoidSymbols[0].until).length > 0);
  });

  it("retires a live rule after the next 8 non-negative outcomes", () => {
    const promoted = updateTraderPolicy(
      emptyTraderPolicy(),
      Array.from({ length: 8 }, (_, i) => lossOutcome(i))
    ).policy;
    const flats = Array.from({ length: 8 }, (_, i) => ({
      symbol: `F${i}.US`,
      realizedPnlUsd: 1,
      viewId: "top-triage-6m",
      reasonCodes: ["filing_event_window"],
    }));
    const { policy } = updateTraderPolicy(promoted, flats);
    const rule = policy.rules.find((row) => row.if.reasonCode === "filing_event_window");
    assert.equal(rule.status, "retired");
  });

  it("keeps nextViewId on top-triage-6m below 5 verified view samples", () => {
    const { policy } = updateTraderPolicy(emptyTraderPolicy(), [
      { symbol: "A.US", realizedPnlUsd: 50, viewId: "top-losers", reasonCodes: [] },
      { symbol: "B.US", realizedPnlUsd: 50, viewId: "top-losers", reasonCodes: [] },
      { symbol: "C.US", realizedPnlUsd: 50, viewId: "top-losers", reasonCodes: [] },
      { symbol: "D.US", realizedPnlUsd: 50, viewId: "top-losers", reasonCodes: [] },
    ]);
    assert.equal(policy.nextViewId, DEFAULT_VIEW_ID);
    assert.equal(policy.viewStats["top-losers"].n, 4);
  });

  it("rejects a proposal outside the whitelist", () => {
    const policy = updateTraderPolicy(
      emptyTraderPolicy(),
      Array.from({ length: 8 }, (_, i) => lossOutcome(i))
    ).policy;
    const rejected = reviewPolicyProposal({ reasonCode: "loosen_risk_gate", then: "skip" }, policy);
    assert.equal(rejected.accepted, false);
    assert.equal(rejected.reason, "not_whitelisted");
    const accepted = reviewPolicyProposal({ reasonCode: "filing_event_window", then: "skip" }, policy);
    assert.equal(accepted.accepted, true);
  });

  it("passes policy through memory merge without clipping it to lessons", () => {
    const policy = { rules: [{ id: "skip:x", if: { reasonCode: "filing_event_window" }, then: "skip", n: 8, status: "live" }] };
    const merged = mergeTraderMemory(
      emptyTraderMemory("local-owner"),
      { lessons: ["note only volume"], policy },
      "local-owner"
    );
    assert.equal(merged.policy.rules[0].status, "live");
    assert.equal(merged.lessons[0].text, "note only volume");
  });
});

describe("cycle policy wiring", () => {
  it("pins heatmap view and strips avoided names", () => {
    const cyclePolicy = buildTraderCyclePolicy(
      {
        policy: { nextViewId: "top-losers", rules: [], viewStats: {} },
        avoidSymbols: [{ symbol: "AAPL.US", until: "2099-01-01T00:00:00Z", reason: "verified_loss" }],
      },
      { pinHeatmapView: true }
    );
    assert.equal(
      resolveHeatmapViewId({ requestedViewId: "defiant-losers", traderPolicy: cyclePolicy }),
      "top-losers"
    );
    const filtered = filterAvoidedHeatmapCompanies(
      [{ symbol: "AAPL.US" }, { symbol: "MSFT.US" }],
      cyclePolicy.avoidSymbols
    );
    assert.deepEqual(
      filtered.companies.map((row) => row.symbol),
      ["MSFT.US"]
    );
    assert.deepEqual(filtered.skippedAvoid, ["AAPL.US"]);
  });
});

describe("computeVerifiedClosePnl", () => {
  it("returns paper P&L only after a full close with a later SELL", () => {
    const fills = [
      { status: "filled", buydySymbol: "TEL.OL", side: "BUY", quantity: 10, limitPrice: 10 },
      { status: "filled", buydySymbol: "TEL.OL", side: "SELL", quantity: 10, limitPrice: 12 },
    ];
    assert.equal(computeVerifiedClosePnl(fills, "TEL.OL"), 20);
    assert.equal(
      computeVerifiedClosePnl([fills[0]], "TEL.OL"),
      null
    );
    assert.equal(
      computeVerifiedClosePnl(
        [
          fills[0],
          { status: "filled", buydySymbol: "TEL.OL", side: "SELL", quantity: 4, limitPrice: 12 },
        ],
        "TEL.OL"
      ),
      null
    );
  });
});

describe("entry decision policy gate", () => {
  const broker = {
    getAccountSummary: async () => ({ cash: 100_000, netLiquidationUsd: 100_000 }),
    getPositions: async () => [],
  };
  const provider = {
    getCompanyDeepDive: async () => ({ companies: [] }),
    getCompanyDisclosures: async () => ({ items: [] }),
  };

  it("blocks BUY on an unexpired avoid and on a live skip rule", async () => {
    const avoid = await evaluateEntryDecision({
      order: { buydySymbol: "AAPL.US", side: "BUY", quantity: 1, limitPrice: 10 },
      broker,
      provider,
      thesis: null,
      policy: emptyTraderPolicy(),
      avoidSymbols: [{ symbol: "AAPL.US", until: "2099-01-01T00:00:00Z", reason: "verified_loss" }],
    });
    assert.ok(avoid.reasons.includes("policy_avoid"));
    assert.equal(avoid.ok, false);

    const ruled = await evaluateEntryDecision({
      order: { buydySymbol: "MSFT.US", side: "BUY", quantity: 1, limitPrice: 10 },
      broker,
      provider,
      thesis: null,
      avoidSymbols: [],
      policy: {
        rules: [
          {
            id: "skip:isin_unresolved",
            if: { reasonCode: "isin_unresolved" },
            then: "skip",
            n: 8,
            sumPnlUsd: -80,
            expectancyUsd: -10,
            status: "live",
          },
        ],
        viewStats: {},
        nextViewId: DEFAULT_VIEW_ID,
      },
    });
    assert.ok(ruled.reasons.includes("isin_unresolved"));
    assert.ok(ruled.reasons.includes("policy_rule"));
  });
});
