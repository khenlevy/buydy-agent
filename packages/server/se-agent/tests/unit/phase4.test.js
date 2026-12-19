import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fitPromptToContext } from "../../src/assembleModelMessages.js";
import { ratchetPlannedStop } from "../../src/decisions/portfolioManager.js";
import { chooseTranchePct } from "../../src/decisions/trancheSize.js";
import { journalAttribution } from "../../src/journal/agentTraderJournal.js";
import { researchStep } from "../../src/research/researchStep.js";
import { resolveTraderCloseTurn } from "../../src/research/traderDecision.js";
import { updateTraderPolicy, emptyTraderPolicy } from "../../src/policy/updateTraderPolicy.js";

describe("close guards", () => {
  it("defers the case after a second invalid close", () => {
    const bad = { ok: false, action: "CALL_TOOL" };
    assert.equal(resolveTraderCloseTurn({ step: "close", decision: bad, retries: 0 }).action, "retry");
    const second = resolveTraderCloseTurn({ step: "close", decision: bad, retries: 1 });
    assert.equal(second.action, "defer");
    assert.equal(second.outcome, "DEFERRED");
    assert.equal(second.reason, "MODEL_INVALID_CLOSE_ACTION");
  });

  it("ignores CLOSE_QUALIFIED while a news shock or stale price is still required", () => {
    const qualified = { ok: true, action: "CLOSE_QUALIFIED", outcome: "QUALIFIED" };
    assert.equal(
      resolveTraderCloseTurn({ step: "filings", mandatory: "news_shock", decision: qualified }).action,
      "ignore_qualified"
    );
    assert.equal(
      resolveTraderCloseTurn({ step: "deep_dive", mandatory: "stale_price", decision: qualified }).action,
      "ignore_qualified"
    );
    const shock = researchStep({
      symbol: "AAA.US",
      status: "OPEN",
      findings: {
        dcf: { value: 0.6 },
        postSnapshotDisclosures: { count: 2, asOf: "2026-11-01T00:00:00.000Z" },
      },
    });
    assert.equal(shock.mandatory, "news_shock");
  });
});

describe("prompt fit", () => {
  it("drops an older tool digest and a dossier line before the board or working memory", () => {
    const fitted = fitPromptToContext(
      [
        {
          role: "user",
          content: [{ type: "tool_result", content: `OLD TOOL ${"x".repeat(400)}` }],
        },
        {
          role: "user",
          content: [{ type: "tool_result", content: "NEW TOOL stays" }],
        },
        {
          role: "user",
          content: [
            "DOSSIER\ndossier line that should go",
            "BOARD DUEL vs AAA.US stays",
            "WORKING MEMORY {\"seat\":\"AAA.US\"}",
            "UNREADABLE the filing text is much longer than the short form",
          ].join("\n\n"),
        },
      ],
      { budgetTokens: 20 }
    );
    const text = JSON.stringify(fitted);
    assert.equal(text.includes("OLD TOOL"), false);
    assert.equal(text.includes("digest omitted"), true);
    assert.equal(text.includes("dossier line that should go"), false);
    assert.equal(text.includes("BOARD DUEL vs AAA.US stays"), true);
    assert.equal(text.includes("WORKING MEMORY"), true);
    assert.equal(text.includes("NEW TOOL stays"), true);
  });
});

describe("trailing stop ratchet", () => {
  it("locks breakeven at +20% and trails at +35% without moving the stop down", () => {
    const breakeven = ratchetPlannedStop({
      entryPrice: 100,
      lastPrice: 120,
      plannedStop: 85,
      atr14: 4,
    });
    assert.equal(breakeven.moved, true);
    assert.equal(breakeven.stop, 102);

    const trail = ratchetPlannedStop({
      entryPrice: 100,
      lastPrice: 140,
      plannedStop: 85,
      atr14: 5,
    });
    assert.equal(trail.stop, 130);

    const noAtr = ratchetPlannedStop({ entryPrice: 100, lastPrice: 140, plannedStop: 85 });
    assert.equal(noAtr.stop, 102);

    const higher = ratchetPlannedStop({
      entryPrice: 100,
      lastPrice: 140,
      plannedStop: 135,
      atr14: 5,
    });
    assert.equal(higher.moved, false);
    assert.equal(higher.stop, 135);
  });
});

describe("tranche size", () => {
  it("uses 6% for a liquid top-decile name and 3.5% when the filing is unreadable", () => {
    const rich = {
      archetype: "POST_BEAT_PULLBACK",
      qualityAdjustedUpside: 0.9,
      missingDuelRounds: 0,
      averageDailyDollarVolume20Usd: 10_000_000,
    };
    assert.equal(chooseTranchePct(rich), 6);
    assert.equal(chooseTranchePct({ ...rich, filingStatus: "UNREADABLE" }), 3.5);
    assert.equal(chooseTranchePct({ archetype: "DEEP_VALUE_COMPOUNDER", missingDuelRounds: 0 }), 5);
  });
});

describe("journal attribution", () => {
  it("keeps archetype, exchange, sector, and industry beside the view stats", () => {
    const attr = journalAttribution({
      buydySymbol: "CCJ.US",
      archetype: "BUYBACK_ETF_DISLOCATION",
      sector: "Energy",
      industry: "Uranium",
    });
    assert.equal(attr.archetype, "BUYBACK_ETF");
    assert.equal(attr.exchange, "US");
    const { policy } = updateTraderPolicy(emptyTraderPolicy(), [
      {
        realizedPnlUsd: 25,
        viewId: "top-triage-6m",
        reasonCodes: [],
        ...attr,
      },
    ]);
    assert.equal(policy.archetypeStats.BUYBACK_ETF.n, 1);
    assert.equal(policy.exchangeStats.US.n, 1);
    assert.equal(policy.sectorStats.Energy.n, 1);
    assert.equal(policy.industryStats.Uranium.n, 1);
    assert.equal(policy.viewStats["top-triage-6m"].n, 1);
    assert.equal(policy.rules.length, 0);
  });
});
