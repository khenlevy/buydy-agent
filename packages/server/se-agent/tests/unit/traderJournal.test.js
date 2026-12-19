import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  clipCycleSummary,
  emptyTraderMemory,
  evaluateOrderRisk,
  evaluatePortfolioHalt,
  formatLessonsForPrompt,
  mergeTraderMemory,
  pruneLessons,
  scaleAtNight,
} from "../../src/index.js";

const SUMMARY_CLIP_MAX = scaleAtNight(880);

describe("trader memory clip, halt, and order risk", () => {
  it("clips cycle summaries to the scaled summary cap", () => {
    const long = "x".repeat(SUMMARY_CLIP_MAX + 80);
    const clipped = clipCycleSummary(long);
    assert.ok(clipped.length <= SUMMARY_CLIP_MAX);
    assert.ok(clipped.endsWith("…"));
  });

  it("halts new buys on drawdown, daily loss, reserved cash, max positions, and ibkr expiry", () => {
    const dd = evaluatePortfolioHalt(
      { equityUsd: 92_000, peakEquityUsd: 100_000, positionCount: 1, deployedPct: 10 },
      { maxDrawdownPct: 8 }
    );
    assert.equal(dd.active, true);
    assert.equal(dd.reason, "drawdown");

    const loss = evaluatePortfolioHalt(
      {
        equityUsd: 97_000,
        peakEquityUsd: 100_000,
        dayStartEquityUsd: 100_000,
        positionCount: 1,
        deployedPct: 10,
      },
      { maxDailyLossUsd: 2000 }
    );
    assert.equal(loss.active, true);
    assert.equal(loss.reason, "daily_loss");

    const cash = evaluatePortfolioHalt(
      { equityUsd: 100_000, peakEquityUsd: 100_000, positionCount: 1, deployedPct: 25 },
      { reservedCashPct: 80 }
    );
    assert.equal(cash.active, true);
    assert.equal(cash.reason, "reserved_cash");

    const pos = evaluatePortfolioHalt(
      { equityUsd: 100_000, peakEquityUsd: 100_000, positionCount: 5, deployedPct: 5 },
      { maxOpenPositions: 5 }
    );
    assert.equal(pos.active, true);
    assert.equal(pos.reason, "max_positions");

    const ibkr = evaluatePortfolioHalt({ ibkrReady: false, equityUsd: 100_000 });
    assert.equal(ibkr.reason, "ibkr_expired");
  });

  it("blocks BUY when haltActive is set", () => {
    const blocked = evaluateOrderRisk(
      {
        buydySymbol: "AAPL.US",
        side: "BUY",
        orderType: "LMT",
        quantity: 1,
        limitPrice: 100,
        stopLossPrice: 90,
        thesis: "test",
      },
      { haltActive: true, requireStopLoss: true, requireThesis: true }
    );
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.reasons.includes("new_buys_halted"));
  });

  it("blocks orders when the symbol exchange session is closed", () => {
    const sunday = new Date("2026-10-25T16:00:00Z");
    const blocked = evaluateOrderRisk(
      {
        buydySymbol: "AAPL.US",
        side: "BUY",
        orderType: "LMT",
        quantity: 1,
        limitPrice: 100,
        stopLossPrice: 90,
        thesis: "test",
      },
      { requireSessionOpen: true, now: sunday }
    );
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.reasons.includes("exchange_session_closed"));
    assert.equal(blocked.exchangeSession.isOpen, false);

    const unknown = evaluateOrderRisk(
      {
        buydySymbol: "BKE1.MU",
        side: "BUY",
        orderType: "LMT",
        quantity: 1,
        limitPrice: 1,
        stopLossPrice: 0.9,
        thesis: "test",
      },
      { requireSessionOpen: true, now: sunday }
    );
    assert.equal(unknown.allowed, false);
    assert.equal(unknown.exchangeSession.known, false);
    assert.ok(unknown.reasons.includes("exchange_session_unknown"));
  });

  it("merges memory without keeping raw dumps", () => {
    const merged = mergeTraderMemory(
      emptyTraderMemory("local-owner"),
      {
        lastCycleSummary: "ok ".repeat(Math.ceil((SUMMARY_CLIP_MAX + 80) / 3)),
        lastActions: [{ type: "preview", symbol: "AAPL.US", oneLiner: "dcf" }],
        lessons: ["AAA.US trim when upside flips"],
      },
      "local-owner"
    );
    assert.ok(merged.lastCycleSummary.length <= SUMMARY_CLIP_MAX);
    assert.equal(merged.lastActions.length, 1);
    assert.equal(merged.lessons[0].text, "AAA.US trim when upside flips");
    assert.equal(merged.lessons[0].ttlCycles, 20);
  });

  it("drops lessons past a 20-cycle TTL and accepts plain strings", () => {
    const kept = pruneLessons(
      [
        { text: "fresh note volume", addedCycle: 30, ttlCycles: 20 },
        { text: "expired note dividend", addedCycle: 5, ttlCycles: 20 },
        "legacy string earnings",
      ],
      30
    );
    assert.equal(kept.length, 2);
    assert.equal(kept[0].text, "fresh note volume");
    assert.equal(kept[1].text, "legacy string earnings");
    assert.equal(kept[1].addedCycle, 30);

    const block = formatLessonsForPrompt({
      cycleCount: 30,
      lessons: kept,
    });
    assert.match(block, /LESSONS \(notes only/);
    assert.match(block, /fresh note volume/);
    assert.equal(block.includes("expired note dividend"), false);
  });
});
