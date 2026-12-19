import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openMarketBuyPlan } from "../../src/decisions/openMarket/buyPlan.js";
import { exchangeAllowsBuy } from "../../src/agentLoop/openMarketBuys.js";
import { keepBestOpportunities } from "../../src/journal/opportunitySlate.js";
import { benchChallenger, benchForExchanges, mergeBench } from "../../src/journal/slate/bench.js";

// Wednesday 15:00 UTC: Paris, XETRA and New York are all open.
const OPEN = new Date("2026-11-18T15:00:00.000Z");

function row(symbol, upside) {
  return {
    symbol,
    type: "stock",
    dcfQuality: "HIGH",
    upsidePct: upside,
    cashQuality: {
      quality: "HIGH",
      cashRoe: 0.24,
      cfoToNetIncome: 1.8,
      fcfConversion: 1.3,
    },
    signs: {
      ValuationDCF_Upside: upside,
      CashROECurrent: 0.24,
      CfoToNetIncomeCurrent: 1.8,
      FCFConversionCurrent: 1.3,
    },
  };
}

describe("quality-first buy plan", () => {
  it("buys the strongest bank seat first, not the market that closes soonest", () => {
    // Paris closes before New York, but the New York name is the stronger seat.
    const plan = openMarketBuyPlan([row("MC.PA", 0.8), row("MSFT.US", 2)], OPEN);
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["MSFT.US", "MC.PA"]
    );
  });

  it("uses the closing order only to break a tie between equal seats", () => {
    const plan = openMarketBuyPlan([row("MSFT.US", 1), row("MC.PA", 1)], OPEN);
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["MC.PA", "MSFT.US"]
    );
  });

  it("never buys a seat ranked past the buy zone, even when its market is open", () => {
    const rows = [row("AAA.US", 3), row("BBB.US", 2), row("CCC.US", 1)];
    const plan = openMarketBuyPlan(rows, OPEN, { buyZone: 2 });
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["AAA.US", "BBB.US"]
    );
    assert.deepEqual(
      plan.belowZone.map((item) => item.symbol),
      ["CCC.US"]
    );
  });
});

describe("provisional seats", () => {
  it("never buys a seat whose research has not qualified it, and gives it no buy-zone place", () => {
    const open = { ...row("OPEN.US", 3), researchStatus: "OPEN" };
    const deferred = { ...row("DEF.US", 2.5), researchStatus: "DEFERRED" };
    const qualified = { ...row("QUAL.US", 2), researchStatus: "QUALIFIED" };
    const legacy = row("OLD.US", 1);
    const plan = openMarketBuyPlan([open, deferred, qualified, legacy], OPEN, { buyZone: 2 });
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["QUAL.US", "OLD.US"]
    );
    assert.deepEqual(
      plan.unconfirmed.map((item) => item.symbol),
      ["OPEN.US", "DEF.US"]
    );
  });

  it("takes a QUALIFIED verdict on an unchanged seat, and seats a new thesis row as provisional", () => {
    const seated = { ...row("AAA.US", 1), researchStatus: "OPEN" };
    const verdict = { ...row("AAA.US", 1), researchStatus: "QUALIFIED" };
    const kept = keepBestOpportunities([seated], [verdict, row("NEW.US", 1)], OPEN.toISOString(), {
      now: OPEN,
    });
    const bySymbol = Object.fromEntries(kept.opportunities.map((r) => [r.symbol, r]));
    assert.equal(bySymbol["AAA.US"].researchStatus, "QUALIFIED");
    assert.equal(bySymbol["NEW.US"].researchStatus, "OPEN");
  });
});

describe("per-exchange daily buys", () => {
  it("lets any seat take the first fill, and only a top-3 seat take the second", () => {
    assert.equal(exchangeAllowsBuy({ bankRank: 8 }, 0), true);
    assert.equal(exchangeAllowsBuy({ bankRank: 3 }, 1), true);
    assert.equal(exchangeAllowsBuy({ bankRank: 4 }, 1), false);
    assert.equal(exchangeAllowsBuy({ bankRank: 1 }, 2), false);
    assert.equal(exchangeAllowsBuy({ bankRank: 4 }, 1, { repeatBuyRank: 5 }), true);
  });
});

describe("bench", () => {
  const entry = (symbol, benchedAt, gap = null) => ({
    symbol,
    type: "stock",
    reason: "Lost.",
    gap,
    benchedAt,
    row: {
      ...row(symbol, 1),
      score: 3,
      reason: "Seated.",
      compared: [{ metric: "x" }],
    },
  });

  it("keeps the newest entry per name and drops expired, seated and held names", () => {
    const merged = mergeBench(
      [entry("OLD.US", "2026-11-01T00:00:00.000Z"), entry("A.US", "2026-11-17T00:00:00.000Z")],
      [
        entry("A.US", "2026-11-18T00:00:00.000Z", -1),
        entry("SEATED.US", "2026-11-18T00:00:00.000Z"),
        entry("HELD.US", "2026-11-18T00:00:00.000Z"),
      ],
      {
        now: OPEN,
        days: 5,
        board: [{ symbol: "SEATED.US" }],
        occupied: ["HELD.US"],
      }
    );
    assert.deepEqual(
      merged.map((item) => [item.symbol, item.gap]),
      [["A.US", -1]]
    );
  });

  it("lists the bench names of the exchanges about to open, smallest gap first", () => {
    const bench = [
      entry("FAR.US", "2026-11-18T00:00:00.000Z", -2),
      entry("NEAR.US", "2026-11-18T00:00:00.000Z", 0),
      entry("SIE.XETRA", "2026-11-18T00:00:00.000Z", 0),
    ];
    assert.deepEqual(
      benchForExchanges(bench, ["US"], OPEN).map((item) => item.symbol),
      ["NEAR.US", "FAR.US"]
    );
  });

  it("re-challenges with today's readings and without the old seat decision", () => {
    const challenger = benchChallenger(entry("A.US", "2026-11-18T00:00:00.000Z"), {
      signs: { ValuationDCF_Upside: 2 },
      metricsAsOf: "2026-11-18T12:00:00.000Z",
    });
    assert.deepEqual(challenger.signs, { ValuationDCF_Upside: 2 });
    assert.equal(challenger.metricsAsOf, "2026-11-18T12:00:00.000Z");
    assert.equal("score" in challenger, false);
    assert.equal("reason" in challenger, false);
    assert.equal("compared" in challenger, false);
  });
});
