// Single job: the owner's menu-bar icon, up for as long as the launchd trader runs.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runningUnderTest } from "@buydy/se-agent";
import { agentTracePort } from "@buydy/se-agent-profile";
import logger from "@buydy/se-logger";
import { keepTray, readTrayMenu } from "./trayAdapter.mjs";

const RELEASE_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "release.js");

/**
 * Quit on the owner's Mac stops this profile's launchd timers. launchd would restart a trader
 * that only exits, and unloading kills this process, so a detached `release.js --stop-timers`
 * does it (the same command as `yarn agent:stop`) and also frees Ollama when no other trader runs.
 */
export function stopOwnerTimers(env = process.env, spawnFn = spawn) {
  logger.business("[agent] quit from the menu bar, stopping the trader timers", {
    action: "agentTrayQuit",
    reason: "owner_quit",
  });
  const child = spawnFn(process.execPath, [RELEASE_SCRIPT, "--stop-timers"], {
    detached: true,
    stdio: "ignore",
    env,
  });
  child.unref?.();
}

/**
 * Show the agent menu in the menu bar beside the owner's trader. The menu comes from the agent
 * page's `/api/menu`, with a local menu while the page is down. Never throws; a test run shows none.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function startOwnerTray(env = process.env, deps = {}) {
  if (runningUnderTest()) return { stop() {}, update() {} };
  const port = agentTracePort(env);
  return (deps.keepTray || keepTray)({
    readMenu: () => readTrayMenu(port),
    onQuit: () => (deps.stopTimers || stopOwnerTimers)(env),
  });
}
