#!/usr/bin/env node
// Local Mac launchd install of the trace page. Reuses watchTrace.js. Never a droplet deploy.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_PROFILES, agentHome, resolveReadStorage } from "@buydy/se-agent-profile";
import { localMacDeployConfig } from "../deployConfig.js";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "watchTrace.js");

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The trace page runs only on this Mac. Any other target is refused.
 * @param {NodeJS.ProcessEnv} env
 */
export function assertTraceLocalTarget(env = process.env) {
  if (process.platform !== "darwin") {
    const err = new Error(`The trace page runs only on the local Mac (found ${process.platform}).`);
    err.reason = "agent_local_only";
    throw err;
  }
  const target = String(env.AGENT_DEPLOY_TARGET || localMacDeployConfig.target)
    .trim()
    .toLowerCase();
  if (target !== localMacDeployConfig.target) {
    const err = new Error(
      `AGENT_DEPLOY_TARGET="${target}": the trace page runs only on the local Mac.`
    );
    err.reason = "agent_local_only";
    throw err;
  }
}

function guiDomain() {
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  return uid !== null ? `gui/${uid}` : null;
}

function tryLaunchctl(args) {
  try {
    execFileSync("launchctl", args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function plistPath(label) {
  return path.join(os.homedir(), "Library", "LaunchAgents", `${label}.plist`);
}

function plistXml({ label, nodeBin, script, home, logDir, env }) {
  const envLines = Object.entries(env)
    .map(
      ([key, value]) => `    <key>${xmlEscape(key)}</key>\n    <string>${xmlEscape(value)}</string>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xmlEscape(label)}</string>
  <key>WorkingDirectory</key>
  <string>${xmlEscape(home)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodeBin)}</string>
    <string>${xmlEscape(script)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${envLines}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xmlEscape(path.join(logDir, "trace-ui.stdout.log"))}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(path.join(logDir, "trace-ui.stderr.log"))}</string>
</dict>
</plist>
`;
}

/** Drop a watcher the cron started so this launchd job can take the page. */
function releaseHeldLock(logDir) {
  const lockPath = path.join(logDir, ".trace-ui.lock");
  if (!fs.existsSync(lockPath)) return;
  const pid = Number(fs.readFileSync(lockPath, "utf8"));
  if (Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
  try {
    fs.unlinkSync(lockPath);
  } catch {
    /* lock already gone */
  }
}

function loadPlist(file) {
  const domain = guiDomain();
  if (domain) tryLaunchctl(["bootout", domain, file]);
  tryLaunchctl(["unload", file]);
  if (domain && tryLaunchctl(["bootstrap", domain, file])) return true;
  return tryLaunchctl(["load", "-w", file]);
}

function unloadPlist(file) {
  const domain = guiDomain();
  if (domain) tryLaunchctl(["bootout", domain, file]);
  tryLaunchctl(["unload", file]);
}

function main() {
  assertTraceLocalTarget(process.env);
  const label = localMacDeployConfig.launchdLabel;
  const file = plistPath(label);
  if (process.argv.includes("--stop")) {
    if (fs.existsSync(file)) unloadPlist(file);
    process.stdout.write(`${JSON.stringify({ ok: true, target: "local-mac", stopped: label })}\n`);
    return;
  }

  const home = agentHome();
  const asked = String(process.env.AGENT_PROFILE || "live")
    .trim()
    .toLowerCase();
  const named = AGENT_PROFILES[asked] ? asked : "live";
  if (named === "live") {
    const err = new Error(
      "The live agent is the client install, which serves its own page on http://127.0.0.1:3927. Name AGENT_PROFILE=paper or sim to install a dev page."
    );
    err.reason = "live_runs_as_client_install";
    throw err;
  }
  const { dir: logDir, profile } = resolveReadStorage(home, named);
  const live = profile ?? AGENT_PROFILES[named];
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  releaseHeldLock(logDir);
  fs.writeFileSync(
    file,
    plistXml({
      label,
      nodeBin: process.execPath,
      script: SCRIPT,
      home,
      logDir,
      env: {
        NODE_ENV: "production",
        AGENT_PROFILE: live.name,
        AGENT_AUDIT_LOG_DIR: logDir,
        AGENT_TRACE_PORT: String(live.tracePort),
      },
    })
  );
  const loaded = loadPlist(file);
  const running = guiDomain() ? tryLaunchctl(["print", `${guiDomain()}/${label}`]) : loaded;
  const summary = {
    ok: running,
    target: "local-mac",
    label,
    plistPath: file,
    logDir,
    tracePort: live.tracePort,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (!summary.ok) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(1);
  }
}
