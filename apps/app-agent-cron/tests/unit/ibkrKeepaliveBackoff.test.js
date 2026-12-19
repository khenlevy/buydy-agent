import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSupervisorState,
  nextKeepaliveDelayMs,
  resetRecoverBackoff,
} from "../../src/security/startIbkrSessionKeepalive/keepaliveBackoff.js";

const HEALTHY = 60_000;

test("unknown failures grow the backoff by 15s from 30s, capped at 5 minutes", () => {
  const state = createSupervisorState();
  const delays = Array.from({ length: 20 }, () => nextKeepaliveDelayMs(state, null, HEALTHY));
  assert.deepEqual(delays.slice(0, 3), [45_000, 60_000, 75_000]);
  assert.equal(delays.at(-1), 300_000);
  assert.equal(state.consecutiveFailures, 20);
  assert.equal(state.degraded, true);
});

test("401 or lost session keeps the healthy cadence without counting a failure", () => {
  const state = createSupervisorState();
  assert.equal(nextKeepaliveDelayMs(state, { reason: "tickle_401" }, HEALTHY), HEALTHY);
  assert.equal(nextKeepaliveDelayMs(state, { sessionLost: true }, HEALTHY), HEALTHY);
  assert.equal(state.consecutiveFailures, 0);
  assert.equal(state.degraded, true);
});

test("ready resets the backoff; requestRecover-style reset keeps degraded", () => {
  const state = createSupervisorState();
  nextKeepaliveDelayMs(state, { reason: "down" }, HEALTHY);
  resetRecoverBackoff(state);
  assert.equal(state.degraded, true);
  assert.equal(state.recoverIntervalMs, 30_000);
  assert.equal(nextKeepaliveDelayMs(state, { readyForBot: true }, HEALTHY), HEALTHY);
  assert.equal(state.degraded, false);
});

test("rate limit waits out the penalty box plus 2s, within 5s..16m", () => {
  const state = createSupervisorState();
  const at = (offsetMs) => ({
    rateLimited: true,
    penaltyUntil: new Date(Date.now() + offsetMs).toISOString(),
  });
  const mid = nextKeepaliveDelayMs(state, at(120_000), HEALTHY);
  assert.ok(mid > 121_000 && mid <= 122_000);
  assert.equal(nextKeepaliveDelayMs(state, at(-60_000), HEALTHY), 5_000);
  assert.equal(nextKeepaliveDelayMs(state, at(3_600_000), HEALTHY), 16 * 60 * 1000);
  assert.equal(state.consecutiveFailures, 0);
});
