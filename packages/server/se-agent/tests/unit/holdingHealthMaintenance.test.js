import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAINTENANCE_UPSIDE_FLOOR_PCT,
  RETHESIS_DAYS,
  evaluateHoldingHealth,
} from "../../src/decisions/portfolioManager.js";

const NOW = new Date("2026-11-30T12:00:00.000Z");

function baseCompany(upside = 0.5) {
  return {
    metrics: {
      valuationDCF: { quality: "HIGH", upsidePct: upside },
      CashROECurrent: 0.12,
    },
  };
}

describe("evaluateHoldingHealth maintenance", () => {
  it(`sells when upside is below ${MAINTENANCE_UPSIDE_FLOOR_PCT}%`, () => {
    const health = evaluateHoldingHealth({
      position: {
        symbol: "AAA.US",
        quantity: 10,
        marketPrice: 20,
        currency: "USD",
      },
      company: baseCompany(0.32),
      thesis: { payload: { upsidePct: 0.8, plannedStopLoss: 15, status: "open" } },
      now: NOW,
    });
    assert.equal(health.action, "SELL");
    assert.ok(health.reasons.includes("upside_below_maintenance_floor"));
    assert.equal(health.reasons.includes("maintenance_upside_floor"), false);
  });

  it(`holds at ${MAINTENANCE_UPSIDE_FLOOR_PCT}% upside floor boundary`, () => {
    const atFloor = MAINTENANCE_UPSIDE_FLOOR_PCT / 100;
    const health = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 10, marketPrice: 20, currency: "USD" },
      company: baseCompany(atFloor),
      thesis: { payload: { upsidePct: atFloor, status: "open", entryAt: NOW.toISOString() } },
      now: NOW,
    });
    assert.equal(health.action, "HOLD");
    assert.equal(health.reasons.includes("upside_below_maintenance_floor"), false);
  });

  it(`flags rethesis_due after ${RETHESIS_DAYS} days without selling`, () => {
    const entryAt = new Date(NOW.getTime() - (RETHESIS_DAYS + 5) * 24 * 60 * 60 * 1000);
    const health = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 10, marketPrice: 20, currency: "USD" },
      company: baseCompany(0.8),
      thesis: {
        payload: {
          upsidePct: 0.8,
          plannedStopLoss: 15,
          entryAt: entryAt.toISOString(),
          status: "open",
        },
      },
      now: NOW,
    });
    assert.equal(health.action, "HOLD");
    assert.ok(health.reasons.includes("thesis_intact"));
    assert.ok(health.reasons.includes("rethesis_due"));
  });

  it("includes upsidePct, stopDistancePct, and daysHeld on HOLD", () => {
    const entryAt = new Date(NOW.getTime() - 10 * 24 * 60 * 60 * 1000);
    const health = evaluateHoldingHealth({
      position: { symbol: "AAA.US", quantity: 10, marketPrice: 20, currency: "USD" },
      company: baseCompany(0.55),
      thesis: {
        payload: {
          upsidePct: 0.55,
          plannedStopLoss: 18,
          entryAt: entryAt.toISOString(),
          status: "open",
        },
      },
      now: NOW,
    });
    assert.equal(health.action, "HOLD");
    assert.equal(health.upsidePct, 0.55);
    assert.equal(health.daysHeld, 10);
    assert.equal(health.stopDistancePct, 10);
    assert.match(health.reasonText, /upside \+55%/);
    assert.match(health.reasonText, /stop \+10%/);
    assert.match(health.reasonText, /held 10d/);
  });
});