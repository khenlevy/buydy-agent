#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_MENU_ITEM, agentMenuItems, drainTrader, readControl } from "@buydy/se-agent";
import {
  agentTracePort,
  customerCurrentPath,
  customerDataHome,
  customerReleaseDir,
  loadCustomerEnv,
  resolveAgentProfile,
} from "@buydy/se-agent-profile";
import {
  checkForUpdate,
  pruneReleases,
  readCurrentSha,
  readUpdateStatus,
  rollbackCurrent,
  stageRelease,
  swapCurrent,
  writeUpdateStatus,
} from "@buydy/se-agent-update";
import { bootstrapCustomerInstall } from "./src/customerBootstrap.js";
import { openCustomerUrl, startTray } from "./src/trayAdapter.mjs";

const LAUNCHER_VERSION = "1.0.0";
const POLL_MS = 60_000;

/**
 * The agent menu from the worker's `/api/menu`. While the worker is down (an update restart, or
 * a failed start) the tray keeps the Buydy item, its dot orange or red, and the actions that
 * need no worker.
 */
const WORKERLESS_ITEMS = new Set([
  AGENT_MENU_ITEM.buydyLogin,
  AGENT_MENU_ITEM.startPause,
  AGENT_MENU_ITEM.quit,
]);

async function readAgentMenu(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/menu`);
    if (res.ok) return (await res.json()).items;
  } catch {
    // The worker is restarting. The local menu below stands in until it answers.
  }
  return agentMenuItems({
    control: readControl(),
    profileName: resolveAgentProfile(process.env).name,
    updateState: readUpdateStatus().state,
    running: false,
    buydyConnected: true,
    brokerLoggedIn: false,
  })
    .filter((item) => WORKERLESS_ITEMS.has(item.id))
    .map((item) =>
      item.id === AGENT_MENU_ITEM.buydyLogin ? { ...item, label: "Buydy Agent" } : item
    );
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

function workerEnv(dataHome, codeRoot) {
  return {
    ...process.env,
    BUYDY_AGENT_HOME: dataHome,
    BUYDY_AGENT_CODE: codeRoot,
    BUYDY_AGENT_INSTALL: process.env.BUYDY_AGENT_INSTALL,
    BUYDY_AGENT_WORKER: "1",
  };
}

export async function runLauncher(options = {}) {
  const cloneRoot =
    options.cloneRoot ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const publicClone = fs.existsSync(path.join(cloneRoot, ".buydy-source-sha"));
  const boot =
    options.bootstrap === false || !publicClone
      ? null
      : bootstrapCustomerInstall(cloneRoot, process.env);
  const dataHome = customerDataHome();
  process.env.BUYDY_AGENT_HOME = dataHome;
  loadCustomerEnv(process.env);

  let codeRoot = publicClone
    ? fs.realpathSync(customerCurrentPath())
    : cloneRoot;
  process.env.BUYDY_AGENT_CODE = codeRoot;
  const port = agentTracePort(process.env);
  const spawnWorker =
    options.spawnWorker ||
    ((root) =>
      spawn(
        process.execPath,
        [path.join(root, "apps", "app-agent-cron", "start.mjs")],
        {
          env: workerEnv(dataHome, root),
          stdio: "inherit",
        },
      ));

  let worker = spawnWorker(codeRoot);
  if (!(await (options.waitForHealth || waitForHealth)(port))) {
    throw new Error(
      `The local UI did not answer http://127.0.0.1:${port}/api/health.`,
    );
  }

  let stopping = false;
  let tray = { started: false, stop() {}, update() {} };
  async function stopWorker() {
    await waitForExit(worker, 8_000);
  }
  async function startWorker(root) {
    worker = spawnWorker(root);
    const ok = await (options.waitForHealth || waitForHealth)(port);
    if (!ok) throw new Error("worker_health_failed");
  }

  async function applyRelease(sha) {
    writeUpdateStatus({
      state: "waiting",
      message: "Update ready, waiting for idle",
      sha,
    });
    const drained = await (options.drainTrader || drainTrader)({
      timeoutMs: 15_000,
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
      return true;
    } catch (err) {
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

  async function pollUpdates() {
    if (stopping) return;
    writeUpdateStatus({ state: "checking", message: "Checking for updates" });
    try {
      const result = await (options.checkForUpdate || checkForUpdate)();
      if (!result.updateAvailable) {
        writeUpdateStatus({
          state: "idle",
          message: "Running",
          sha: result.currentSha,
        });
        return;
      }
      if (result.manifest.minLauncherVersion > LAUNCHER_VERSION) {
        writeUpdateStatus({
          state: "idle",
          message: "A newer launcher is required",
          sha: result.manifest.sha,
        });
        return;
      }
      writeUpdateStatus({
        state: "staging",
        message: "Staging update",
        sha: result.manifest.sha,
      });
      await (options.stageRelease || stageRelease)({
        sha: result.manifest.sha,
      });
      await applyRelease(result.manifest.sha);
    } catch (err) {
      writeUpdateStatus({
        state: "idle",
        message: err?.message || "Update check failed",
      });
    }
  }

  tray = await (options.startTray || startTray)({
    readMenu: () => readAgentMenu(port),
    onQuit: () => shutdown("tray"),
  });

  async function shutdown(reason) {
    if (stopping) return;
    stopping = true;
    process.stderr.write(`Stopping (${reason}).\n`);
    clearInterval(pollTimer);
    await stopWorker();
    tray.stop();
  }

  const pollTimer = setInterval(() => {
    pollUpdates().catch((err) => {
      writeUpdateStatus({
        state: "idle",
        message: err?.message || "Update check failed",
      });
    });
  }, options.pollMs || POLL_MS);
  pollTimer.unref?.();

  if (String(process.env.HEADLESS || "").toLowerCase() !== "true") {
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

  return { port, tray, boot, shutdown, pollUpdates, applyRelease };
}

const invoked =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  runLauncher().catch((err) => {
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(1);
  });
}
