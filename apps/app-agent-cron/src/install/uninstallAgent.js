// Single job: remove a client install and everything it set up: the IBKR gateway process, the
// local model, the system tools its installer added (not ones the user already had), the agent's
// home (code, data, settings, logs, gateway, downloaded Node), and the login item. Each step runs
// even when an earlier one fails, and each failure is logged with its reason.
import { spawn as spawnAsync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { customerInstallHome } from "@buydy/se-agent-profile";
import { stopIbkrGatewayProcess } from "@buydy/se-ibkr";
import logger from "@buydy/se-logger";
import { localMacDeployConfig } from "../../deployConfig.js";
import { forgetAddedTools, readAddedTools } from "./addedTools.js";
import { CLIENT_LOGIN_TASK, unregisterLoginItem } from "./loginItem.js";

/** Commands that remove the recorded tools, in order. */
export function removeToolCommands({ manager, ids }) {
  if (manager === "brew") {
    return [
      ...(ids.includes("ollama") ? [["brew", "services", "stop", "ollama"]] : []),
      ...ids.map((id) => ["brew", "uninstall", "--ignore-dependencies", id]),
    ];
  }
  if (manager === "winget") {
    return ids.map((id) => ["winget", "uninstall", "--id", id, "-e", "--silent"]);
  }
  return [];
}

function quote(arg) {
  return `'${String(arg).replace(/'/g, "''")}'`;
}

/**
 * The Windows tail, run by a detached PowerShell once this process has exited: node.exe and the
 * agent's files are in use until then.
 */
export function windowsCleanupScript({ pid, home, record, commands }) {
  const lines = [
    `Wait-Process -Id ${Number(pid)} -Timeout 60 -ErrorAction SilentlyContinue`,
    `Get-Process -Name ollama -ErrorAction SilentlyContinue | Stop-Process -Force`,
    ...commands.map((cmd) => `& ${cmd.map(quote).join(" ")} *> $null`),
    `Remove-Item -Recurse -Force -LiteralPath ${quote(home)} -ErrorAction SilentlyContinue`,
    `Remove-Item -Force -LiteralPath ${quote(record)} -ErrorAction SilentlyContinue`,
    `schtasks /Delete /F /TN ${quote(CLIENT_LOGIN_TASK)} *> $null`,
  ];
  return lines.join("\n");
}

function step(action, fn, failures) {
  try {
    fn();
  } catch (err) {
    failures.push(action);
    logger.warn("[agent] uninstall step failed, continuing", {
      action: "agentUninstallStepFailed",
      reason: action,
      error: err?.message || String(err),
    });
  }
}

function run(cmd, spawn) {
  const res = spawn(cmd[0], cmd.slice(1), { encoding: "utf8" });
  if (res.error?.code === "ENOENT") return;
  if (res.status !== 0) throw new Error(`${cmd.join(" ")}: ${String(res.stderr || "").trim()}`);
}

/**
 * Remove everything. Call after the worker and the tray have stopped. On macOS the last step
 * (`launchctl bootout`) ends this process; on Windows a detached cleanup finishes after it exits.
 *
 * @param {{ env?: NodeJS.ProcessEnv, platform?: string, spawn?: typeof spawnSync, detach?: Function, unregister?: Function, stopGateway?: Function }} [options]
 * @returns {{ failures: string[] }}
 */
export function uninstallAgent(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const spawn = options.spawn || spawnSync;
  const home = customerInstallHome(env);
  const tools = readAddedTools(env);
  const commands = removeToolCommands(tools);
  const failures = [];
  logger.business("agent uninstall started", { action: "agentUninstallStarted", tools: tools.ids });

  // Leave the folder that is about to be deleted.
  process.chdir(os.homedir());
  step("gateway_stop_failed", () => (options.stopGateway || stopIbkrGatewayProcess)(), failures);
  step(
    "model_remove_failed",
    () => run(["ollama", "rm", localMacDeployConfig.defaultModel], spawn),
    failures
  );

  if (platform === "win32") {
    const script = windowsCleanupScript({
      pid: process.pid,
      home,
      record: `${home}-tools.json`,
      commands,
    });
    const detach =
      options.detach ||
      ((text) =>
        spawnAsync("powershell", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", text], {
          detached: true,
          stdio: "ignore",
        }).unref());
    step("cleanup_start_failed", () => detach(script), failures);
    return { failures };
  }

  for (const cmd of commands) step("tool_remove_failed", () => run(cmd, spawn), failures);
  step("home_remove_failed", () => fs.rmSync(home, { recursive: true, force: true }), failures);
  step("tools_record_remove_failed", () => forgetAddedTools(env), failures);
  logger.business("agent uninstall finished", {
    action: "agentUninstallFinished",
    failures,
  });
  step(
    "login_item_remove_failed",
    () => (options.unregister || unregisterLoginItem)({ platform, spawn }),
    failures
  );
  return { failures };
}
