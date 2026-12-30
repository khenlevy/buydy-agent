import test from "node:test";
import assert from "node:assert/strict";
import { agentTradingSettings, AGENT_PROFILES, customerSizing } from "../../src/index.js";

const live = agentTradingSettings(AGENT_PROFILES.live);

test("a public install scales with the account when .env says nothing", () => {
  assert.deepEqual(customerSizing({}, live), {
    AGENT_RISK_MAX_NOTIONAL_USD: live.AGENT_RISK_MAX_NOTIONAL_USD,
    AGENT_RISK_MAX_OPEN_POSITIONS: live.AGENT_RISK_MAX_OPEN_POSITIONS,
    AGENT_RISK_RESERVED_CASH_PCT: "1",
    AGENT_RISK_MAX_DEPLOYED_PCT: "99",
    AGENT_RISK_MAX_DAILY_LOSS_PCT: "3",
    AGENT_RISK_MAX_DAILY_LOSS_USD: "0",
  });
});

test("an install that saved the earlier small limits keeps them", () => {
  const out = customerSizing(
    {
      AGENT_RISK_MAX_NOTIONAL_USD: "1000",
      AGENT_RISK_MAX_DAILY_LOSS_USD: "100",
      AGENT_RISK_MAX_OPEN_POSITIONS: "5",
    },
    live
  );
  assert.equal(out.AGENT_RISK_MAX_NOTIONAL_USD, "1000");
  assert.equal(out.AGENT_RISK_MAX_DAILY_LOSS_USD, "100");
  assert.equal(out.AGENT_RISK_MAX_OPEN_POSITIONS, "5");
});

test("a .env can lower a limit and never pass the ceiling", () => {
  const out = customerSizing(
    {
      AGENT_RISK_MAX_NOTIONAL_USD: "999999999",
      AGENT_RISK_MAX_DAILY_LOSS_USD: "999999",
      AGENT_RISK_MAX_DAILY_LOSS_PCT: "50",
      AGENT_RISK_MAX_OPEN_POSITIONS: "abc",
    },
    live
  );
  assert.equal(out.AGENT_RISK_MAX_NOTIONAL_USD, live.AGENT_RISK_MAX_NOTIONAL_USD);
  assert.equal(out.AGENT_RISK_MAX_DAILY_LOSS_USD, live.AGENT_RISK_MAX_DAILY_LOSS_USD);
  assert.equal(out.AGENT_RISK_MAX_DAILY_LOSS_PCT, "3");
  assert.equal(out.AGENT_RISK_MAX_OPEN_POSITIONS, live.AGENT_RISK_MAX_OPEN_POSITIONS);
  assert.equal(
    customerSizing({ AGENT_RISK_MAX_DAILY_LOSS_PCT: "1.5" }, live).AGENT_RISK_MAX_DAILY_LOSS_PCT,
    "1.5"
  );
});

test("a .env can keep more cash, never less than the 1% for fees", () => {
  const deployed = (value) =>
    customerSizing({ AGENT_RISK_MAX_DEPLOYED_PCT: value }, live).AGENT_RISK_MAX_DEPLOYED_PCT;
  assert.equal(deployed("50"), "50");
  assert.equal(deployed("100"), "99");
});
