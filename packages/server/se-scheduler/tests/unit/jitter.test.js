import assert from "node:assert/strict";
import test from "node:test";
import { jitterMs, makeJitteredSchedulerFn } from "../../src/index.js";

test("zero jitter keeps the base interval", () => {
  assert.equal(jitterMs(600_000, 0), 600_000);
});

test("the scheduler refuses a missing tick", () => {
  assert.throws(
    () => makeJitteredSchedulerFn({ tick: null, baseIntervalMs: 1000 }),
    /tick and positive baseIntervalMs required/
  );
});
