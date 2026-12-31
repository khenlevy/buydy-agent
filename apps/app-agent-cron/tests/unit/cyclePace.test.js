import assert from "node:assert/strict";
import test from "node:test";
import {
  BURST_CYCLE_DELAY_MS,
  IDLE_CYCLE_DELAY_MS,
  nextCycleDelayMs,
} from "../../src/cyclePace.js";

const openCase = {
  marketOpen: true,
  caseOpen: true,
  caseExchange: "US",
  filledExchanges: [],
  buysToday: 0,
  deployedPct: 40,
};

test("nextCycleDelayMs bursts only while the buy slot is still open", () => {
  assert.equal(nextCycleDelayMs(openCase), BURST_CYCLE_DELAY_MS);
  assert.equal(nextCycleDelayMs({ ...openCase, caseOpen: false }), IDLE_CYCLE_DELAY_MS);
  assert.equal(nextCycleDelayMs({ ...openCase, filledExchanges: ["US"] }), IDLE_CYCLE_DELAY_MS);
  assert.equal(nextCycleDelayMs({ ...openCase, buysToday: 12 }), IDLE_CYCLE_DELAY_MS);
  assert.equal(nextCycleDelayMs({ ...openCase, deployedPct: 86.25 }), IDLE_CYCLE_DELAY_MS);
  const roomy = { ...openCase, maxDeployedPct: 99 };
  assert.notEqual(nextCycleDelayMs({ ...roomy, deployedPct: 90 }), IDLE_CYCLE_DELAY_MS);
  assert.equal(nextCycleDelayMs({ ...roomy, deployedPct: 99 }), IDLE_CYCLE_DELAY_MS);
  assert.equal(BURST_CYCLE_DELAY_MS, 250);
  assert.equal(IDLE_CYCLE_DELAY_MS, 5000);
});

test("a pass that ran out of candidates waits two minutes, unless a case is open", () => {
  assert.equal(nextCycleDelayMs({ queueExhausted: true, marketOpen: true }), 120_000);
  assert.equal(nextCycleDelayMs({ queueExhausted: true, marketOpen: true, caseOpen: true }), 250);
});
