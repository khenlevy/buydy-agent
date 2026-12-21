import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { drainTrader } from "../../src/drainTrader.js";
import {
  markTraderStatus,
  readControl,
  startControl,
} from "../../src/supervisorControl.js";

test("drainTrader pauses and returns when the trader reports paused", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-drain-"));
  startControl("paper", dir);
  const pending = drainTrader({ dir, timeoutMs: 1000, intervalMs: 20 });
  setTimeout(() => markTraderStatus("paused", dir), 40);
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(readControl(dir).paused, true);
  assert.equal(readControl(dir).status, "paused");
});

test("drainTrader times out when the trader never pauses", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-drain-"));
  startControl("paper", dir);
  const result = await drainTrader({ dir, timeoutMs: 80, intervalMs: 20 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "drain_timeout");
  assert.equal(readControl(dir).paused, true);
});
