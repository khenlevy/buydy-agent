// Runs the loopback Ollama daemon: launchd agent start/stop, health wait, detached fallback, model pull.

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import logger from "@buydy/se-logger";
import { checkOllamaHealth } from "@buydy/se-ollama";
import { localMacDeployConfig } from "../../../deployConfig.js";
import { buildOllamaLaunchAgentPlist } from "./launchAgentPlists.js";
import {
  isLaunchAgentLoaded,
  loadLaunchAgent,
  reloadLaunchAgent,
  unloadLaunchAgent,
} from "./launchctl.js";
import { launchAgentPlistPath } from "./localMacPaths.js";

const OLLAMA_LOOPBACK_URL = "http://127.0.0.1:11434";

async function waitForLoopbackOllama(maxWaitMs = 15_000, model = "") {
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    const health = await checkOllamaHealth({ baseUrl: OLLAMA_LOOPBACK_URL, model });
    if (health.ok) return health;
    await new Promise((r) => setTimeout(r, 600));
  }
  return checkOllamaHealth({ baseUrl: OLLAMA_LOOPBACK_URL, model });
}

/** `ollama serve` detached on loopback, logging into `logDir` (for non-GUI sessions). */
function spawnDetachedLoopbackOllama(ollamaBinPath, logDir) {
  const outFd = fs.openSync(path.join(logDir, "ollama.stdout.log"), "a");
  const errFd = fs.openSync(path.join(logDir, "ollama.stderr.log"), "a");
  const child = spawn(ollamaBinPath, ["serve"], {
    detached: true,
    stdio: ["ignore", outFd, errFd],
    env: {
      ...process.env,
      OLLAMA_HOST: localMacDeployConfig.ollamaBindHost,
      OLLAMA_ORIGINS: "http://127.0.0.1,http://localhost",
    },
  });
  child.unref();
}

/**
 * Write and (re)load the Ollama LaunchAgent, then wait for the loopback API. When launchctl did
 * not spawn it (e.g. non-GUI session) a detached loopback daemon is started. Throws when still down.
 * @returns {Promise<Object>} The healthy `checkOllamaHealth` result
 */
export async function startLoopbackOllama({ ollamaBinPath, logDir, plistPath, model }) {
  fs.writeFileSync(plistPath, buildOllamaLaunchAgentPlist({ ollamaBinPath, logDir }), "utf8");
  reloadLaunchAgent(plistPath);

  let health = await waitForLoopbackOllama(4_000, model);
  if (!health.ok) {
    spawnDetachedLoopbackOllama(ollamaBinPath, logDir);
    health = await waitForLoopbackOllama(12_000, model);
  }
  if (!health.ok) {
    throw new Error(
      `Local Ollama failed to start on http://${localMacDeployConfig.ollamaBindHost}: ${health.error || "unreachable"}`
    );
  }
  return health;
}

/** `ollama pull <model>` against the loopback daemon. */
export function pullOllamaModel(ollamaBinPath, model) {
  logger.business("[release:agent] pulling local model", { model });
  execFileSync(ollamaBinPath, ["pull", model], {
    stdio: "inherit",
    env: {
      ...process.env,
      OLLAMA_HOST: localMacDeployConfig.ollamaBindHost,
    },
  });
}

/**
 * Load the loopback Ollama agent when it is not already running.
 * A start does not reload an Ollama that is already up.
 */
export function ensureOllamaLaunchAgent() {
  const label = localMacDeployConfig.ollamaServiceLabel;
  const plistPath = launchAgentPlistPath(label);
  if (!fs.existsSync(plistPath)) {
    return { started: false, alreadyRunning: false, reason: "plist_missing" };
  }
  if (isLaunchAgentLoaded(label)) {
    return { started: false, alreadyRunning: true, ollamaRunning: true };
  }
  const started = loadLaunchAgent(plistPath);
  return {
    started,
    alreadyRunning: false,
    ollamaRunning: isLaunchAgentLoaded(label),
  };
}

/** SIGTERM every process listening on loopback 11434 (no listener is fine). */
function killOllamaListeners() {
  let out;
  try {
    out = execFileSync("lsof", ["-nP", "-iTCP:11434", "-sTCP:LISTEN", "-t"], {
      encoding: "utf8",
    });
  } catch {
    return; // nothing is listening
  }
  for (const line of out.split("\n")) {
    const pid = Number(line.trim());
    if (!Number.isInteger(pid) || pid <= 0) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      /* already exited */
    }
  }
}

/**
 * Unload the Ollama launch agent and stop a leftover loopback listener.
 * This frees the model from RAM. Research cases, the screen, and the board stay on disk.
 */
export function stopOllamaDaemon() {
  const plistPath = launchAgentPlistPath(localMacDeployConfig.ollamaServiceLabel);
  if (fs.existsSync(plistPath)) unloadLaunchAgent(plistPath);
  killOllamaListeners();
  return {
    ollamaRunning: isLaunchAgentLoaded(localMacDeployConfig.ollamaServiceLabel),
  };
}
