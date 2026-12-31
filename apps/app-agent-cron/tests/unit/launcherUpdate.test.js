import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { customerReleaseDir } from "@buydy/se-agent-profile";
import { readCurrentSha, swapCurrent } from "@buydy/se-agent-update";

async function updatingLauncher(waitForTrader) {
  const install = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-upd-"));
  process.env.BUYDY_AGENT_INSTALL = install;
  process.env.IBKR_ACCOUNT_ID = "U1234567";
  process.env.STOCKS_AGENT_ACCESS_TOKEN = "bdy_agt_test_token_value";
  for (const sha of ["old", "new"]) {
    const dir = customerReleaseDir(sha);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, ".buydy-source-sha"), `${sha}\n`);
  }
  swapCurrent(customerReleaseDir("old"));
  const { runLauncher } = await import("../../launcher.mjs");
  const started = [];
  const launcher = await runLauncher({
    cloneRoot: customerReleaseDir("old"),
    ensureNode: false,
    ensureRuntime: async () => {},
    keepTray: () => ({ stop() {} }),
    spawnWorker: (root) => (started.push(path.basename(root)), { exitCode: 0 }),
    waitForHealth: async () => true,
    waitForTrader: () => waitForTrader(started.at(-1)),
    checkForUpdate: async () => ({ updateAvailable: false, currentSha: "old" }),
    drainTrader: async () => ({ ok: true }),
    relaunch: async () => {},
    pollMs: 3_600_000,
  });
  return { launcher, started };
}

test("a release whose trader does not start is rolled back though its page answers", async () => {
  const { launcher, started } = await updatingLauncher(async (sha) => sha === "old");
  assert.equal(await launcher.applyRelease("new"), false);
  assert.deepEqual(started, ["old", "new", "old"]);
  assert.equal(readCurrentSha(), "old");
  await launcher.shutdown("test");
});

test("waitForTrader follows the trader's own status", async () => {
  const { waitForTrader } = await import("../../launcher.mjs");
  const ask = (status) => waitForTrader({ timeoutMs: 30, intervalMs: 5, read: () => ({ status }) });
  assert.equal(await ask("running"), true);
  assert.equal(await ask("setup"), true);
  assert.equal(await ask("error"), false);
  assert.equal(await ask("starting"), false);
});

test("only a drain by an older launcher counts as its pause", async () => {
  const { pausedByOlderLauncher } = await import("../../start.mjs");
  const updating = { state: "updating" };
  assert.equal(pausedByOlderLauncher({ paused: true, draining: false }, updating), true);
  assert.equal(pausedByOlderLauncher({ paused: true, draining: true }, updating), false);
  assert.equal(pausedByOlderLauncher({ paused: true, draining: false }, { state: "idle" }), false);
});

test("after an update the launcher restarts itself from the new release", async () => {
  const install = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-upd-"));
  process.env.BUYDY_AGENT_INSTALL = install;
  // Setup is done, so the launcher does not open the page.
  process.env.IBKR_ACCOUNT_ID = "U1234567";
  process.env.STOCKS_AGENT_ACCESS_TOKEN = "bdy_agt_test_token_value";
  for (const sha of ["old", "new"]) {
    const dir = customerReleaseDir(sha);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, ".buydy-source-sha"), `${sha}\n`);
  }
  swapCurrent(customerReleaseDir("old"));
  const { runLauncher } = await import("../../launcher.mjs");
  const started = [];
  let relaunched = 0;
  const fakeChild = () => ({ exitCode: 0 });
  const launcher = await runLauncher({
    cloneRoot: customerReleaseDir("old"),
    ensureNode: false,
    ensureRuntime: async () => {},
    keepTray: () => ({ stop() {} }),
    spawnWorker: (root) => (started.push(path.basename(root)), fakeChild()),
    waitForHealth: async () => true,
    checkForUpdate: async () => ({ updateAvailable: false, currentSha: "old" }),
    waitForTrader: async () => true,
    drainTrader: async () => ({ ok: true }),
    relaunch: async () => {
      relaunched += 1;
    },
    pollMs: 3_600_000,
  });
  assert.equal(launcher.boot, null, "a launcher inside the install home does not reinstall");
  assert.equal(await launcher.applyRelease("new"), true);
  assert.deepEqual(started, ["old", "new"]);
  assert.equal(relaunched, 1);
  await launcher.shutdown("test");
});
