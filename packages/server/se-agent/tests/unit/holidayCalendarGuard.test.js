import { test } from "node:test";
import assert from "node:assert/strict";
import { executeOpenMarketBuy } from "../../src/decisions/openMarketBuy.js";

const buy = (symbol, now) =>
  executeOpenMarketBuy({
    row: { symbol, decisionInputs: {} },
    broker: { name: "ibkr" },
    allowOrderPlacement: false,
    now: new Date(now),
  });

test("no buy on a day past the exchange's known holiday calendar", async () => {
  // Monday 4 January 2027, 10:00 in Shanghai: the calendar is known through 1 January.
  const result = await buy("600028.SHG", "2027-01-04T02:00:00Z");
  assert.equal(result.placed, false);
  assert.equal(result.reason, "holiday_calendar_unknown");
  assert.equal(result.exchange, "SHG");
  assert.equal(result.knownThrough, "2027-01-01");
});

test("a day the calendar covers goes on to the other checks", async () => {
  const result = await buy("600028.SHG", "2026-12-18T02:00:00Z");
  assert.equal(result.placed, false);
  assert.notEqual(result.reason, "holiday_calendar_unknown");
});
