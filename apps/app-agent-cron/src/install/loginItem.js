// Single job: start the agent's launcher at login (macOS LaunchAgent, Windows logon task), and now.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { customerCurrentPath, customerDataHome } from "@buydy/se-agent-profile";
import {
  LAUNCHD_PATH,
  buildLaunchAgentPlist,
} from "../deploy/releaseLocalMac/launchAgentPlists.js";
import { loadLaunchAgent, unloadLaunchAgent } from "../deploy/releaseLocalMac/launchctl.js";

/** The launchd label and the Windows task name of a client install. */
export const CLIENT_LOGIN_LABEL = "co.buydy.agent";
export const CLIENT_LOGIN_TASK = "Buydy Agent";

/** The launcher of the current release: after an update the next start runs the new one. */
function launcherScript(env) {
  return path.join(customerCurrentPath(env), "apps", "app-agent-cron", "launcher.mjs");
}

function xmlEscape(text) {
  return String(text).replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * The Windows task: at logon, and again one minute after any failed exit (a crash, or the
 * launcher's restart after an update), with no time limit.
 */
export function clientLogonTaskXml({ nodePath, env = process.env }) {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><LogonTrigger><Enabled>true</Enabled></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xmlEscape(nodePath)}</Command><Arguments>"${xmlEscape(launcherScript(env))}"</Arguments></Exec></Actions>
</Task>
`;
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
    workingDirectory: customerDataHome(env),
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
    const xml = path.join(customerDataHome(env), "logon-task.xml");
    fs.mkdirSync(path.dirname(xml), { recursive: true });
    // schtasks reads task XML as UTF-16.
    fs.writeFileSync(xml, `\ufeff${clientLogonTaskXml({ nodePath, env })}`, "utf16le");
    runQuiet("schtasks", ["/Create", "/F", "/TN", CLIENT_LOGIN_TASK, "/XML", xml], spawn);
    runQuiet("schtasks", ["/Run", "/TN", CLIENT_LOGIN_TASK], spawn);
    return { kind: "logon_task" };
  }
  throw new Error(`The Buydy agent runs on macOS and Windows, not ${platform}.`);
}

/**
 * Remove the login item. On macOS the plist goes first, then `bootout`, which also ends this
 * process when it runs under that LaunchAgent, so call it last. On Windows the task is deleted.
 *
 * @param {{ platform?: string, spawn?: typeof spawnSync, home?: string, unload?: Function }} [options]
 */
export function unregisterLoginItem(options = {}) {
  const platform = options.platform || process.platform;
  const spawn = options.spawn || spawnSync;
  if (platform === "darwin") {
    const plist = clientLoginPlistPath(options.home);
    const copy = path.join(os.tmpdir(), `${CLIENT_LOGIN_LABEL}.plist`);
    if (fs.existsSync(plist)) fs.renameSync(plist, copy);
    (options.unload || unloadLaunchAgent)(copy);
    fs.rmSync(copy, { force: true });
    return { kind: "launchagent" };
  }
  if (platform === "win32") {
    spawn("schtasks", ["/Delete", "/F", "/TN", CLIENT_LOGIN_TASK], { encoding: "utf8" });
    return { kind: "logon_task" };
  }
  return { kind: "none" };
}
