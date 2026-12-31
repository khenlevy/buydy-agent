import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { acquireLauncherLock, probeLauncher } from "../../src/install/launcherLock.js";

const LOCK_MODULE = new URL("../../src/install/launcherLock.js", import.meta.url).href;

function lockPath() {
  if (process.platform === "win32")
    return `\\\\.\\pipe\\buydy-test-${process.pid}-${Math.random()}`;
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "buydy-lock-")), "l.sock");
}

test("only one launcher holds the lock, and the next one gets it after a release", async () => {
  const file = lockPath();
  const first = await acquireLauncherLock({ lockPath: file });
  assert.equal(first.held, true);
  assert.deepEqual(await acquireLauncherLock({ lockPath: file }), {
    held: false,
    pid: process.pid,
  });
  assert.equal((await probeLauncher(file)).state, "running");
  await first.release();
  assert.equal((await probeLauncher(file)).state, "free");
  const next = await acquireLauncherLock({ lockPath: file });
  assert.equal(next.held, true);
  await next.release();
});

test("a restart waits for the launcher that is stopping", async () => {
  const file = lockPath();
  const old = await acquireLauncherLock({ lockPath: file });
  old.stopping();
  const waiting = acquireLauncherLock({ lockPath: file });
  setTimeout(() => old.release(), 400);
  const next = await waiting;
  assert.equal(next.held, true);
  await next.release();
});

test("a killed launcher leaves nothing that blocks the next start", async () => {
  const file = lockPath();
  const code = `const { acquireLauncherLock } = await import(${JSON.stringify(LOCK_MODULE)});
    await acquireLauncherLock({ lockPath: ${JSON.stringify(file)} });
    console.log("held"); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code]);
  await new Promise((resolve) => child.stdout.once("data", resolve));
  assert.equal((await acquireLauncherLock({ lockPath: file })).held, false);
  child.kill("SIGKILL");
  await new Promise((resolve) => child.once("exit", resolve));
  const next = await acquireLauncherLock({ lockPath: file });
  assert.equal(next.held, true);
  await next.release();
});

test("a second launcher starts no worker and no menu icon", async () => {
  process.env.BUYDY_AGENT_INSTALL = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-one-"));
  const { runLauncher } = await import("../../launcher.mjs");
  const never = () => assert.fail("a second launcher must not start anything");
  const res = await runLauncher({
    ensureNode: false,
    acquireLock: async () => ({ held: false, pid: 7 }),
    ensureRuntime: never,
    keepTray: never,
    spawnWorker: never,
  });
  assert.deepEqual(res, { alreadyRunning: true, pid: 7 });
});

test("a lock that cannot be made does not keep the agent off", async () => {
  if (process.platform === "win32") return;
  const tooLong = path.join(os.tmpdir(), `buydy-${"x".repeat(150)}.sock`);
  const lock = await acquireLauncherLock({ lockPath: tooLong });
  assert.equal(lock.held, true);
  await lock.release();
});
