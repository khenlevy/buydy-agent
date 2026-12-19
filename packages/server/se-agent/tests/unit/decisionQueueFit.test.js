import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { orderAttemptProblem, saleCloseFacts } from "../../src/decisions/decisionProblems.js";

describe("decision queue fit", () => {
  it("files a missing trade plan on plan.inputs", () => {
    const row = orderAttemptProblem({
      symbol: "AAPL.US",
      placed: false,
      reason: "trade_plan_unavailable",
    });
    assert.equal(row.kind, "absent");
    assert.equal(row.path, "plan.inputs");
    assert.equal(row.reasonCode, "TRADE_PLAN_UNAVAILABLE");
    assert.equal(row.job, "clampTradePlan");
    assert.notEqual(row.path, "broker.order");
  });

  it("accepts a hold-floor sale and does not file a missing reason", () => {
    const filed = saleCloseFacts([
      {
        buydySymbol: "AAPL.US",
        realizedPnlUsd: 12.5,
        exitReasonCodes: ["maintenance_upside_floor"],
      },
    ]);
    assert.equal(filed.problems.length, 0);
    assert.ok(filed.present.includes("AAPL.US:sale.reason"));
  });
});
