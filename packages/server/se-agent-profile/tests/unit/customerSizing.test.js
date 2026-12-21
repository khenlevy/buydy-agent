import test from "node:test";
import assert from "node:assert/strict";
import { agentTradingSettings, AGENT_PROFILES, customerSizing } from "../../src/index.js";

const live = agentTradingSettings(AGENT_PROFILES.live);

test("a public install starts small when .env says nothing", () => {
  assert.deepEqual(customerSizing({}, live), {
    AGENT_RISK_MAX_NOTIONAL_USD: "1000",
    AGENT_RISK_MAX_DAILY_LOSS_USD: "100",
    AGENT_RISK_MAX_OPEN_POSITIONS: "5",
  });
});

test("the user raises the size in .env, up to the profile ceiling and never past it", () => {
  const out = customerSizing(
    { AGENT_RISK_MAX_NOTIONAL_USD: "5000", AGENT_RISK_MAX_DAILY_LOSS_USD: "999999", AGENT_RISK_MAX_OPEN_POSITIONS: "abc" },
    live,
  );
  assert.equal(out.AGENT_RISK_MAX_NOTIONAL_USD, "5000");
  assert.equal(out.AGENT_RISK_MAX_DAILY_LOSS_USD, live.AGENT_RISK_MAX_DAILY_LOSS_USD);
  assert.equal(out.AGENT_RISK_MAX_OPEN_POSITIONS, "5");
});
