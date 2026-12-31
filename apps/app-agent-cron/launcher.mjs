#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STARTING_STATUS, drainTrader, markTraderStatus, readControl } from "@buydy/se-agent";
import {
  agentTracePort,
  customerCurrentPath,
  customerDataHome,
  customerInstallHome,
  customerReleaseDir,
  loadCustomerEnv,
  isMainModule,
} from "@buydy/se-agent-profile";
import {
  checkForUpdate,
  pruneReleases,
  readCurrentSha,
  rollbackCurrent,
  stageRelease,
  swapCurrent,
  writeUpdateStatus,
} from "@buydy/se-agent-update";
import { bootstrapCustomerInstall } from "./src/customerBootstrap.js";
import { customerSetupMissing, reloadCustomerAgentToken } from "./src/customerEnv.js";
import { ensureCustomerNode, ensureCustomerRuntime } from "./src/customerRuntime.js";
import { confirmUninstall } from "./src/install/confirmUninstall.js";
import { acquireLauncherLock } from "./src/install/launcherLock.js";
import { terminalSetupActive } from "./src/install/setupMarker.js";
import { uninstallAgent } from "./src/install/uninstallAgent.js";
import { keepTray, openCustomerUrl, readTrayMenu } from "./src/trayAdapter.mjs";

const POLL_MS = 60_000;

/**
 * Exit code that asks the login item (launchd KeepAlive on failure, the Windows task's restart on
 * failure) to start the launcher again. The login item runs the launcher from `current`, so after
 * an update the next start runs the new launcher too: every part of a client is the latest release.
 */
export const RELAUNCH_EXIT_CODE = 75;

function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function waitForExit(child, ms) {
  if (!child || child.exitCode != null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, ms);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

async function waitForHealth(port) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.status === 200) return true;
    } catch {
      // The worker is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

/**
 * The trader answered its first tick, or the worker waits for setup or a pause. A trader that
 * exits (`error`) or never answers is a failed start, even when the page is up.
 */
export async function waitForTrader({
  timeoutMs = 90_000,
  intervalMs = 500,
  read = readControl,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { status } = read();
    if (status === "error") return false;
    if (status !== STARTING_STATUS) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

/** The worker's environment. The saved Buydy token wins: the user may have signed in since we started. */
export function workerEnv(dataHome, codeRoot) {
  return reloadCustomerAgentToken({
    ...process.env,
    BUYDY_AGENT_HOME: dataHome,
    BUYDY_AGENT_CODE: codeRoot,
    BUYDY_AGENT_INSTALL: process.env.BUYDY_AGENT_INSTALL,
    BUYDY_AGENT_WORKER: "1",
  });
}

/**
 * Run the agent. When it already runs, this returns `{ alreadyRunning: true }` and changes nothing,
 * so a second start never puts two traders on one account.
 */
export async function runLauncher(options = {}) {
  if (options.ensureNode !== false) ensureCustomerNode();
  const lock = await (options.acquireLock || acquireLauncherLock)();
  if (!lock.held) {
    process.stderr.write(
      `The Buydy agent is already running (process ${lock.pid ?? "unknown"}).\n`
    );
    return { alreadyRunning: true, pid: lock.pid };
  }
  const cloneRoot =
    options.cloneRoot || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const publicClone = fs.existsSync(path.join(cloneRoot, ".buydy-source-sha"));
  // The installed launcher (`install.sh` / `install.ps1`) is already in place; a public tree run
  // from elsewhere installs itself into the stable home first.
  const installed = isInside(cloneRoot, customerInstallHome());
  const boot =
    options.bootstrap === false || !publicClone || installed
      ? null
      : bootstrapCustomerInstall(cloneRoot, process.env);
  const dataHome = customerDataHome();
  process.env.BUYDY_AGENT_HOME = dataHome;
  loadCustomerEnv(process.env);
  await (options.ensureRuntime || ensureCustomerRuntime)(process.env);

  let codeRoot = publicClone ? fs.realpathSync(customerCurrentPath()) : cloneRoot;
  process.env.BUYDY_AGENT_CODE = codeRoot;
  const port = agentTracePort(process.env);
  const spawnWorker =
    options.spawnWorker ||
    ((root) =>
      spawn(process.execPath, [path.join(root, "apps", "app-agent-cron", "start.mjs")], {
        env: workerEnv(dataHome, root),
        stdio: "inherit",
      }));

  let stopping = false;
  let pollTimer = null;
  // A release that failed its health check and was rolled back is not retried by this launcher;
  // the next publish (or the next start) tries again.
  let failedSha = null;
  // The icon comes up first and stays while the launcher runs: a worker that fails to start
  // shows as a red Buydy item instead of no icon at all.
  const tray = (options.keepTray || keepTray)({
    readMenu: () => readTrayMenu(port, fetch, { uninstallable: publicClone }),
    onQuit: () => shutdown("tray").finally(() => process.exit(0)),
    onUninstall: () => uninstall(),
    ...(options.startTray ? { startTrayFn: options.startTray } : {}),
  });

  let worker = spawnWorker(codeRoot);
  if (!(await (options.waitForHealth || waitForHealth)(port))) {
    process.stderr.write(
      `The local UI did not answer http://127.0.0.1:${port}/api/health. The menu bar shows the agent as not running; Quit stops it.\n`
    );
  }
  async function stopWorker() {
    await waitForExit(worker, 8_000);
  }
  async function startWorker(root) {
    // The last status belongs to the worker that just stopped.
    markTraderStatus(STARTING_STATUS);
    worker = spawnWorker(root);
    const ok = await (options.waitForHealth || waitForHealth)(port);
    if (!ok) throw new Error("worker_health_failed");
    if (!(await (options.waitForTrader || waitForTrader)())) throw new Error("trader_start_failed");
  }

  async function applyRelease(sha) {
    writeUpdateStatus({
      state: "waiting",
      message: "Update ready, waiting for idle",
      sha,
    });
    const drained = await (options.drainTrader || drainTrader)({
      timeoutMs: 45_000,
    });
    if (!drained.ok) {
      writeUpdateStatus({
        state: "waiting",
        message: "Update ready, waiting for idle",
        sha,
      });
      return false;
    }
    writeUpdateStatus({ state: "updating", message: "Updating", sha });
    const previous = codeRoot;
    const previousSha = readCurrentSha();
    await stopWorker();
    try {
      swapCurrent(customerReleaseDir(sha));
      codeRoot = fs.realpathSync(customerCurrentPath());
      await startWorker(codeRoot);
      pruneReleases([sha, previousSha].filter(Boolean));
      writeUpdateStatus({ state: "idle", message: "Running", sha });
      // The new worker answered; now restart the launcher itself from the new release.
      await (options.relaunch || relaunch)();
      return true;
    } catch (err) {
      failedSha = sha;
      process.stderr.write(`Update ${sha} failed (${err?.message || err}); rolling back.\n`);
      await stopWorker();
      rollbackCurrent(previous);
      codeRoot = previous;
      await startWorker(codeRoot);
      writeUpdateStatus({
        state: "rolled_back",
        message: "Update failed (rolled back)",
        sha,
      });
      return false;
    }
  }

  // A download or a drain can outlast the poll interval; two polls never stage or swap together.
  let polling = false;
  async function pollUpdates() {
    if (stopping || polling) return;
    polling = true;
    try {
      await pollOnce();
    } finally {
      polling = false;
    }
  }

  async function pollOnce() {
    writeUpdateStatus({ state: "checking", message: "Checking for updates" });
    try {
      const result = await (options.checkForUpdate || checkForUpdate)();
      if (!result.updateAvailable) {
        writeUpdateStatus({
          state: "idle",
          message: "Up to date",
          sha: result.currentSha,
        });
        return;
      }
      if (result.manifest.sha === failedSha) return;
      writeUpdateStatus({
        state: "staging",
        message: "Staging update",
        sha: result.manifest.sha,
      });
      await (options.stageRelease || stageRelease)({
        manifest: result.manifest,
      });
      await applyRelease(result.manifest.sha);
    } catch (err) {
      writeUpdateStatus({
        state: "idle",
        message: err?.message || "Update check failed",
      });
    }
  }

  async function relaunch() {
    await shutdown("update");
    process.exit(RELAUNCH_EXIT_CODE);
  }

  /** Uninstall from the menu: ask, stop the worker and the icon, then remove everything. */
  async function uninstall() {
    if (stopping || !(options.confirmUninstall || confirmUninstall)()) return;
    await shutdown("uninstall");
    (options.uninstallAgent || uninstallAgent)();
    process.exit(0);
  }

  async function shutdown(reason) {
    if (stopping) return;
    stopping = true;
    lock.stopping();
    process.stderr.write(`Stopping (${reason}).\n`);
    clearInterval(pollTimer);
    await stopWorker();
    tray.stop();
    await lock.release();
  }

  pollTimer = setInterval(() => {
    pollUpdates().catch((err) => {
      writeUpdateStatus({
        state: "idle",
        message: err?.message || "Update check failed",
      });
    });
  }, options.pollMs || POLL_MS);
  pollTimer.unref?.();

  // The page opens only while setup is unfinished, so a start at login stays quiet. The installer
  // guides setup in its own window, so the page stays closed then.
  if (customerSetupMissing(process.env).length && !terminalSetupActive(process.env)) {
    openCustomerUrl(`http://127.0.0.1:${port}`);
  }
  pollUpdates().catch((err) => {
    writeUpdateStatus({
      state: "idle",
      message: err?.message || "Update check failed",
    });
  });

  const onSignal = (signal) => {
    shutdown(signal).finally(() => process.exit(0));
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  return { port, tray, boot, shutdown, pollUpdates, applyRelease, uninstall };
}

const invoked = isMainModule(import.meta.url);
if (invoked) {
  runLauncher().catch((err) => {
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(1);
  });
}
