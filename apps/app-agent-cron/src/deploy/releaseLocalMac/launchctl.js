// launchctl wrappers for the user's GUI domain: is-loaded, load (bootstrap), unload (bootout), reload.

import { execFileSync } from "node:child_process";
import fs from "node:fs";

/** `gui/<uid>`, or null where `process.getuid` is unavailable. */
function launchAgentGuiDomain() {
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  return uid !== null ? `gui/${uid}` : null;
}

/** Run launchctl quietly; true on exit 0, false on any failure. */
function tryLaunchctl(args) {
  try {
    execFileSync("launchctl", args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function isLaunchAgentLoaded(label) {
  const domain = launchAgentGuiDomain();
  if (!domain) return false;
  return tryLaunchctl(["print", `${domain}/${label}`]);
}

/**
 * True while the job has a process. A job stays loaded after a clean exit (Quit in the menu bar),
 * so loaded does not mean running.
 */
export function isLaunchAgentRunning(label) {
  const domain = launchAgentGuiDomain();
  if (!domain) return false;
  try {
    const text = execFileSync("launchctl", ["print", `${domain}/${label}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return /^\s*pid = \d+$/m.test(text);
  } catch {
    // Not loaded.
    return false;
  }
}

/** `bootout` from the GUI domain, then legacy `unload`; both ignore "not loaded". */
export function unloadLaunchAgent(plistPath) {
  const domain = launchAgentGuiDomain();
  if (domain) tryLaunchctl(["bootout", domain, plistPath]);
  tryLaunchctl(["unload", plistPath]);
  return true;
}

/**
 * Unload and delete the plist. macOS loads every plist in LaunchAgents at login, so a job that is
 * only unloaded comes back after a restart.
 */
export function removeLaunchAgent(plistPath, unload = unloadLaunchAgent) {
  if (!fs.existsSync(plistPath)) return false;
  unload(plistPath);
  fs.rmSync(plistPath, { force: true });
  return true;
}

/** `bootstrap` into the GUI domain, else legacy `load -w`. Throws when the plist is missing. */
export function loadLaunchAgent(plistPath) {
  if (!fs.existsSync(plistPath)) {
    const err = new Error(
      `LaunchAgent plist missing at ${plistPath}. Run yarn release:agent first.`
    );
    err.code = "ERR_LAUNCH_AGENT_PLIST_MISSING";
    throw err;
  }
  const domain = launchAgentGuiDomain();
  if (domain && tryLaunchctl(["bootstrap", domain, plistPath])) return true;
  return tryLaunchctl(["load", "-w", plistPath]);
}

export function reloadLaunchAgent(plistPath) {
  unloadLaunchAgent(plistPath);
  return loadLaunchAgent(plistPath);
}
