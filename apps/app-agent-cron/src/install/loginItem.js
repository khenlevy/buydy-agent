// Single job: start the agent's launcher at login (macOS LaunchAgent, Windows logon task), and now.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { customerDataHome, customerLauncherDir } from "@buydy/se-agent-profile";
import {
  LAUNCHD_PATH,
  buildLaunchAgentPlist,
} from "../deploy/releaseLocalMac/launchAgentPlists.js";
import { loadLaunchAgent, unloadLaunchAgent } from "../deploy/releaseLocalMac/launchctl.js";

/** The launchd label and the Windows task name of a client install. */
export const CLIENT_LOGIN_LABEL = "co.buydy.agent";
export const CLIENT_LOGIN_TASK = "Buydy Agent";

function launcherScript(env) {
  return path.join(customerLauncherDir(env), "apps", "app-agent-cron", "launcher.mjs");
}

/** Path of the client LaunchAgent plist. */
export function clientLoginPlistPath(home = os.homedir()) {
  return path.join(home, "Library", "LaunchAgents", `${CLIENT_LOGIN_LABEL}.plist`);
}

/**
 * The client LaunchAgent: the launcher at login, restarted after a crash but not after Quit.
 *
 * @param {{ nodePath: string, env?: NodeJS.ProcessEnv }} input
 */
export function clientLoginPlist({ nodePath, env = process.env }) {
  const logs = path.join(customerDataHome(env), "logs");
  return buildLaunchAgentPlist({
    label: CLIENT_LOGIN_LABEL,
    workingDirectory: customerLauncherDir(env),
    programArguments: [nodePath, launcherScript(env)],
    env: [["PATH", LAUNCHD_PATH]],
    stdoutPath: path.join(logs, "launcher.stdout.log"),
    stderrPath: path.join(logs, "launcher.stderr.log"),
    keepAlive: "crash",
  });
}

function runQuiet(cmd, args, spawn) {
  const res = spawn(cmd, args, { encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args[0]} failed: ${String(res.stderr || res.stdout || "").trim()}`);
  }
}

/**
 * Register the launcher to start at login and start it now. A second run replaces the first.
 *
 * @param {{ nodePath?: string, env?: NodeJS.ProcessEnv, platform?: string, spawn?: typeof spawnSync, home?: string }} [options]
 * @returns {{ kind: "launchagent"|"logon_task", path?: string }}
 */
export function registerLoginItem(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const nodePath = options.nodePath || process.execPath;
  const spawn = options.spawn || spawnSync;
  if (platform === "darwin") {
    const plist = clientLoginPlistPath(options.home);
    fs.mkdirSync(path.dirname(plist), { recursive: true });
    fs.mkdirSync(path.join(customerDataHome(env), "logs"), { recursive: true });
    fs.writeFileSync(plist, clientLoginPlist({ nodePath, env }));
    (options.unload || unloadLaunchAgent)(plist);
    if (!(options.load || loadLaunchAgent)(plist)) {
      throw new Error(`launchctl could not load ${plist}.`);
    }
    return { kind: "launchagent", path: plist };
  }
  if (platform === "win32") {
    const command = `"${nodePath}" "${launcherScript(env)}"`;
    runQuiet(
      "schtasks",
      [
        "/Create",
        "/F",
        "/SC",
        "ONLOGON",
        "/RL",
        "LIMITED",
        "/TN",
        CLIENT_LOGIN_TASK,
        "/TR",
        command,
      ],
      spawn
    );
    runQuiet("schtasks", ["/Run", "/TN", CLIENT_LOGIN_TASK], spawn);
    return { kind: "logon_task" };
  }
  throw new Error(`The Buydy agent runs on macOS and Windows, not ${platform}.`);
}
