import assert from "node:assert/strict";
import test from "node:test";
import { codeChosenTool } from "../../src/agentLoop/traderTurn.js";

test("a buy check runs before the open case's research, which the gate would refuse", () => {
  const machine = {
    symbol: "SOLBE1.JSE",
    step: "deep_dive",
    tool: "get_company_deep_dive",
    input: {},
  };
  const run = { pass: { readinessSymbol: "ITH.LSE" }, researchSeen: new Set() };
  const order = [];
  for (let i = 0; i < 3; i += 1) {
    const { tool } = codeChosenTool(run, machine);
    order.push(tool);
    run.researchSeen.add(tool);
  }
  assert.deepEqual(order, [
    "get_broker_account_and_positions",
    "get_exchange_session",
    "assess_trade_decision",
  ]);
  run.pass.readinessSymbol = null; // assess_trade_decision clears it
  assert.equal(codeChosenTool(run, machine).tool, "get_company_deep_dive");
});
