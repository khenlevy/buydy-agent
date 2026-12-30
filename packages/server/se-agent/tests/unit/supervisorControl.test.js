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

test("setup needed shows its step in the menu with an orange dot", async () => {
  const { agentStatusDot, agentStatusLabel } = await import("../../src/agentMenu.js");
  const { SETUP_NEEDED_STATUS, markSetupNeeded, readControl, markTraderStatus } = await import(
    "../../src/supervisorControl.js"
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-setup-"));
  markSetupNeeded("Start MongoDB.", dir);
  const control = readControl(dir);
  assert.equal(control.status, SETUP_NEEDED_STATUS);
  assert.equal(agentStatusLabel({ control, profileName: "live" }), "Setup needed: Start MongoDB.");
  assert.equal(agentStatusDot({ control }), "orange");
  markTraderStatus("running", dir);
  assert.equal(readControl(dir).detail, "");
});
