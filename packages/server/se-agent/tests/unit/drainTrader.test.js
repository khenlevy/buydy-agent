import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { drainTrader } from "../../src/drainTrader.js";
import { markTraderStatus, readControl, startControl } from "../../src/supervisorControl.js";

function tempDir(status) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-drain-"));
  startControl("paper", dir);
  markTraderStatus(status, dir);
  return dir;
}

test("drainTrader holds the trader without touching the user's pause", async () => {
  const dir = tempDir("running");
  const pending = drainTrader({ dir, timeoutMs: 1000, intervalMs: 20 });
  setTimeout(() => markTraderStatus("paused", dir), 40);
  assert.equal((await pending).ok, true);
  assert.equal(readControl(dir).draining, true);
  assert.equal(readControl(dir).paused, false);
});

test("a busy trader times out and carries on", async () => {
  const dir = tempDir("running");
  const result = await drainTrader({ dir, timeoutMs: 80, intervalMs: 20 });
  assert.equal(result.reason, "drain_timeout");
  assert.equal(readControl(dir).draining, false);
});

test("a failed trader or one waiting for setup never blocks an update", async () => {
  for (const status of ["error", "setup", "waiting for Buydy connection"]) {
    const result = await drainTrader({ dir: tempDir(status), timeoutMs: 80, intervalMs: 20 });
    assert.equal(result.ok, true, status);
  }
});
