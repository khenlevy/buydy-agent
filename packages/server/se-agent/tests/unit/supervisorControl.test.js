import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  markTraderStatus,
  pauseAgent,
  readControl,
  resumeAgent,
  startControl,
} from "../../src/supervisorControl.js";

test("control commands change pause, and status writes only when it changes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-control-"));
  startControl("paper", dir);
  assert.equal(readControl(dir).paused, false);
  pauseAgent(dir);
  assert.equal(readControl(dir).paused, true);
  resumeAgent(dir);
  assert.equal(readControl(dir).paused, false);
  const first = markTraderStatus("paused", dir);
  const second = markTraderStatus("paused", dir);
  assert.equal(first.status, "paused");
  assert.equal(second.status, "paused");
  assert.equal(readControl(dir).paused, false);
});
