#!/usr/bin/env node
// Single job: finish a one-line install from an unpacked, checked release. The shell installer
// (install.sh / install.ps1) puts the system tools in place and calls this. With a person at the
// terminal it then guides setup there; without one, the agent page opens instead.
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentTracePort, loadCustomerEnv, isMainModule } from "@buydy/se-agent-profile";
import { localMacDeployConfig } from "../../deployConfig.js";
import { bootstrapCustomerInstall } from "../customerBootstrap.js";
import { recordAddedTools } from "./addedTools.js";
import { registerLoginItem } from "./loginItem.js";
import { clearTerminalSetup, markTerminalSetup } from "./setupMarker.js";
import { canAskInTerminal, runTerminalSetup } from "./terminalSetup.js";

const RELEASE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

const OLLAMA_WAIT_MS = 60_000;

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Ollama was started a moment ago by the shell installer. `ollama pull` fails at once when its
 * server is not listening yet, so wait for `ollama list` to answer first.
 */
export function waitForOllama(
  spawn = spawnSync,
  { timeoutMs = OLLAMA_WAIT_MS, sleep = pause } = {}
) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = spawn("ollama", ["list"], { stdio: "ignore" });
    if (res.error?.code === "ENOENT" || res.status === 0) return res.status === 0;
    if (Date.now() >= deadline) return false;
    sleep(1_000);
  }
}

/** The model needs about 16 GB of memory; say so before a slow first start surprises anyone. */
export function memoryWarning(totalBytes = os.totalmem()) {
  const gb = Math.round(totalBytes / 1024 ** 3);
  if (gb >= 15) return null;
  return `This computer has ${gb} GB of memory. The agent's AI model works best with 16 GB, so it may run slowly here.`;
}

/** The local model, pulled once; Ollama skips it when it is already there. */
export function pullModel(model = localMacDeployConfig.defaultModel, spawn = spawnSync) {
  waitForOllama(spawn);
  const res = spawn("ollama", ["pull", model], { stdio: "inherit" });
  if (res.error?.code === "ENOENT") {
    throw new Error("Ollama is not installed. Run the installer again; it installs Ollama first.");
  }
  if (res.status !== 0) {
    throw new Error(
      `ollama pull ${model} failed. Check the internet connection and run the installer again.`
    );
  }
}

/**
 * Install the release at `releaseRoot` into the agent's home and start it at login and now.
 *
 * @param {{ releaseRoot?: string, env?: NodeJS.ProcessEnv, pull?: Function, register?: Function }} [options]
 */
export function installAgent(options = {}) {
  const env = options.env || process.env;
  recordAddedTools(env.BUYDY_ADDED_TOOLS, env);
  const warning = (options.memoryWarning || memoryWarning)();
  if (warning) process.stdout.write(`${warning}\n`);
  (options.pull || pullModel)();
  const boot = bootstrapCustomerInstall(options.releaseRoot || RELEASE_ROOT, env, {
    prebuilt: true,
  });
  const login = (options.register || registerLoginItem)({ env });
  return { ...boot, login };
}

const invoked = isMainModule(import.meta.url);
if (invoked) {
  const guided = canAskInTerminal();
  try {
    // Before the login item starts the launcher, which would open the agent page itself.
    if (guided) markTerminalSetup();
    const result = installAgent();
    process.stdout.write(
      `Buydy agent ${result.sha.slice(0, 8)} is installed in ${result.install} and starts at login.\n`
    );
    if (guided) {
      const env = loadCustomerEnv({ ...process.env, BUYDY_AGENT_HOME: result.data });
      await runTerminalSetup({ port: agentTracePort(env) });
    } else {
      process.stdout.write(
        "The Buydy icon is in the menu bar; the agent page opens to finish setup.\n"
      );
    }
  } catch (err) {
    process.stderr.write(`${err?.message || err}\n`);
    process.exitCode = 1;
  } finally {
    clearTerminalSetup();
  }
}
