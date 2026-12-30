import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pauseAgent, readControl } from "@buydy/se-agent";
import { keepTray, readTrayMenu } from "../../src/trayAdapter.mjs";
import { stopOwnerTimers } from "../../src/ownerTray.js";
import { createTraderPauseGate } from "../../src/traderPauseGate.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("the menu comes from the agent page, with a local menu while the page is down", async () => {
  const served = await readTrayMenu(4100, async () => ({
    ok: true,
    json: async () => ({ items: [{ id: "buydy-login", label: "Buydy Logged In" }] }),
  }));
  assert.equal(served[0].label, "Buydy Logged In");
  const local = await readTrayMenu(4100, async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.deepEqual(
    local.map((item) => item.id),
    ["buydy-login", "start-pause", "quit"]
  );
  assert.equal(local[0].label, "Buydy Agent");
  assert.equal(local[0].dot, "red", "a page that does not answer shows as not running");
});

test("the icon is started again after a failed start and after the helper dies", async () => {
  const starts = [];
  let helperExit = null;
  const startTrayFn = async (opts) => {
    starts.push(opts);
    if (starts.length === 1) return { started: false, reason: "tray binary missing", stop() {} };
    helperExit = opts.onHelperExit;
    return { started: true, stop() {}, update() {} };
  };
  const kept = keepTray({ readMenu: async () => [], onQuit() {}, startTrayFn, retryMs: 1 });
  await kept.ready;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(starts.length, 2, "a failed start is retried");
  assert.equal(kept.current().started, true);
  helperExit(1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(starts.length, 3, "a dead helper is started again");
  kept.stop();
});

test("HEADLESS is not retried", async () => {
  let starts = 0;
  const kept = keepTray({
    readMenu: async () => [],
    onQuit() {},
    retryMs: 1,
    startTrayFn: async () => {
      starts += 1;
      return { started: false, reason: "headless", stop() {} };
    },
  });
  await kept.ready;
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(starts, 1);
  kept.stop();
});

test("Quit on the owner's Mac stops the launchd timers with a detached release.js", () => {
  const calls = [];
  stopOwnerTimers({ AGENT_PROFILE: "live" }, (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return { unref() {} };
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].args[0], /release\.js$/);
  assert.equal(calls[0].args[1], "--stop-timers");
  assert.equal(calls[0].opts.detached, true);
  assert.equal(calls[0].opts.env.AGENT_PROFILE, "live");
});

test("the pause gate holds a paused trader and releases the model once", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pause-gate-"));
  let unloads = 0;
  const gate = createTraderPauseGate({
    dir,
    unloadModel: async () => {
      unloads += 1;
      return { unloaded: true };
    },
  });
  assert.equal(await gate.beforeTick(), true);
  assert.equal(readControl(dir).status, "running");
  pauseAgent(dir);
  assert.equal(await gate.beforeTick(), false);
  assert.equal(await gate.beforeTick(), false);
  assert.equal(readControl(dir).status, "paused");
  assert.equal(unloads, 1);

  let interrupted = 0;
  const stop = gate.watch({ interruptCycle: () => (interrupted += 1) });
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  stop();
  assert.ok(interrupted >= 1, "a pause interrupts the running cycle");
  await tick();
});

test("a blocked trader waits with its reason", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pause-gate-"));
  const gate = createTraderPauseGate({
    dir,
    blockedStatus: () => "waiting for Buydy connection",
    unloadModel: async () => ({ unloaded: false, reason: "ollama_unreachable" }),
  });
  assert.equal(await gate.beforeTick(), false);
  assert.equal(readControl(dir).status, "waiting for Buydy connection");
});
