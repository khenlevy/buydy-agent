import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DUEL_METRICS, buildDuelSummary } from "../../src/decisions/boardDuel.js";
import { clearsBuyQualityBar } from "../../src/decisions/buyQualityBar.js";
import { evaluateHoldingHealth } from "../../src/decisions/portfolioManager.js";

function seat(symbol, pct) {
  return {
    symbol,
    industry: "Software",
    signs: { "sector:ValuationDCF_Upside": pct },
  };
}

function holding({ upside, entry, cash }) {
  const metrics = {
    valuationDCF: { quality: "HIGH", upsidePct: upside },
  };
  if (cash !== undefined) metrics.CashROECurrent = cash;
  return evaluateHoldingHealth({
    position: { symbol: "AAA.US", quantity: 10, marketPrice: 20, currency: "USD" },
    company: { metrics },
    thesis: { payload: { upsidePct: entry, status: "open" } },
  });
}

describe("buildDuelSummary", () => {
  it("treats a 0.14 gap as even and a 0.15 gap as a win", () => {
    const even = buildDuelSummary(seat("NEW.US", 0.64), seat("OLD.US", 0.5));
    assert.equal(even.metricBreakdown[0].result, "EVEN_ROUND");
    assert.equal(even.netScore, 0);

    const win = buildDuelSummary(seat("NEW.US", 0.65), seat("OLD.US", 0.5));
    assert.equal(win.metricBreakdown[0].result, "win");
    assert.equal(win.wins, 1);
    assert.equal(win.netScore, 0);
    assert.equal(win.displacement, "INSUFFICIENT_SHARED_ROUNDS");
  });

  it("keeps the stock duel to the six peer rounds", () => {
    assert.deepEqual(
      [...DUEL_METRICS],
      [
        "ValuationDCF_Upside",
        "ValuationLynch_Upside",
        "EvToEbitdaCurrent",
        "NetDebtToEBITDACurrent",
        "DebtToEquityCurrent",
        "PriceToEarningsCurrent",
      ]
    );
  });
});

describe("evaluateHoldingHealth hold floor", () => {
  it("holds 0.47 after a 0.52 entry and sells at 0.24", () => {
    assert.equal(holding({ upside: 0.47, entry: 0.52 }).action, "HOLD");
    const sold = holding({ upside: 0.24, entry: 0.52 });
    assert.equal(sold.action, "SELL");
    assert.ok(
      sold.reasons.includes("upside_below_maintenance_floor") ||
        sold.reasons.includes("entry_edge_halved")
    );
  });

  it("sells when cash ROE is no longer positive", () => {
    const sold = holding({ upside: 0.8, entry: 0.8, cash: 0 });
    assert.equal(sold.action, "SELL");
    assert.ok(sold.reasons.includes("cash_quality_broken"));
  });

  it("sells when cash quality is LOW and holds when it is N/A", () => {
    const sold = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 10, marketPrice: 20, currency: "USD" },
      company: {
        metrics: {
          valuationDCF: { quality: "HIGH", upsidePct: 0.8 },
          cashQuality: {
            quality: "LOW",
            cashRoe: -0.02,
            cfoToNetIncome: 1.1,
            fcfConversion: 0.8,
            reasonCode: "NON_POSITIVE_RATIO",
          },
        },
      },
      thesis: { payload: { upsidePct: 0.8, status: "open" } },
    });
    assert.equal(sold.action, "SELL");
    assert.ok(sold.reasons.includes("cash_quality_broken"));

    const held = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 10, marketPrice: 20, currency: "USD" },
      company: {
        metrics: {
          valuationDCF: { quality: "HIGH", upsidePct: 0.8 },
          CashROECurrent: 0,
          cashQuality: { quality: "N/A", cashRoe: null, reasonCode: "MISSING_DATA" },
        },
      },
      thesis: { payload: { upsidePct: 0.8, status: "open" } },
    });
    assert.equal(held.action, "HOLD");
    assert.equal(held.reasons.includes("cash_quality_broken"), false);
    assert.equal(
      clearsBuyQualityBar({
        dcfQuality: "HIGH",
        upsidePct: 0.8,
        cashQuality: { quality: "N/A", reasonCode: "MISSING_DATA" },
        signs: { ValuationDCF_Upside: 0.8 },
      }),
      false
    );
  });

  it("does not sell when upside and cash are missing", () => {
    const result = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 10, marketPrice: 20, currency: "USD" },
      company: { metrics: { valuationDCF: { quality: "HIGH" } } },
      thesis: { payload: { status: "open" } },
    });
    assert.equal(result.action, "HOLD");
  });
});
