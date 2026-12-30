// Builds the launchd plist XML for the loopback Ollama daemon and the zero-inbound trader.

import path from "node:path";
import { localMacAgentEnvForwardKeys, localMacDeployConfig } from "../../../deployConfig.js";
import { AGENT_PROFILES } from "@buydy/se-agent-profile";
import { agentHomeDir, packageRoot } from "./localMacPaths.js";
import { normalizeLaunchNodeEnv } from "./localMacEnv.js";

const LOOPBACK_ORIGINS = "http://127.0.0.1,http://localhost";
export const LAUNCHD_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

function xmlEscape(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** `<key>`/`<string>` lines for each `[key, value]` pair, indented for the env dict. */
function envDictLines(entries) {
  return entries
    .map(
      ([key, value]) => `    <key>${xmlEscape(key)}</key>\n    <string>${xmlEscape(value)}</string>`
    )
    .join("\n");
}

/**
 * One RunAtLoad LaunchAgent document. `keepAlive` "always" (default) restarts on every exit;
 * "crash" restarts only after a failure, so a Quit (exit 0) stays quit until the next login.
 * @param {{ label: string, workingDirectory?: string, programArguments: string[],
 *   env: Array<[string, string]>, stdoutPath: string, stderrPath: string,
 *   keepAlive?: "always"|"crash" }} spec
 */
export function buildLaunchAgentPlist(spec) {
  const keepAlive =
    spec.keepAlive === "crash"
      ? "<dict>\n    <key>SuccessfulExit</key>\n    <false/>\n  </dict>"
      : "<true/>";
  const workDir =
    spec.workingDirectory === undefined
      ? ""
      : `  <key>WorkingDirectory</key>\n  <string>${xmlEscape(spec.workingDirectory)}</string>\n`;
  const args = spec.programArguments.map((arg) => `    <string>${xmlEscape(arg)}</string>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xmlEscape(spec.label)}</string>
${workDir}  <key>ProgramArguments</key>
  <array>
${args.join("\n")}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${envDictLines(spec.env)}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  ${keepAlive}
  <key>StandardOutPath</key>
  <string>${xmlEscape(spec.stdoutPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(spec.stderrPath)}</string>
</dict>
</plist>
`;
}

/**
 * Generates the macOS `launchd` plist XML for the local Ollama daemon,
 * strictly bound to `127.0.0.1:11434` so LAN/Wi-Fi devices can never reach it.
 *
 * @param {{ ollamaBinPath: string, logDir: string, label?: string }} opts
 */
export function buildOllamaLaunchAgentPlist(opts) {
  return buildLaunchAgentPlist({
    label: opts.label || localMacDeployConfig.ollamaServiceLabel,
    programArguments: [opts.ollamaBinPath, "serve"],
    env: [
      ["OLLAMA_HOST", "127.0.0.1:11434"],
      ["OLLAMA_ORIGINS", LOOPBACK_ORIGINS],
    ],
    stdoutPath: path.join(opts.logDir, "ollama.stdout.log"),
    stderrPath: path.join(opts.logDir, "ollama.stderr.log"),
  });
}

/** Fixed trader env (loopback LLM, strict-local privacy) plus the per-install values. */
function traderBaseEnv(opts) {
  const allowOrderPlacement = String(opts.allowOrderPlacement) === "true";
  return [
    ["NODE_ENV", normalizeLaunchNodeEnv(opts.nodeEnv)],
    ["OLLAMA_HOST", "127.0.0.1:11434"],
    ["AGENT_DEPLOY_MODE", opts.deployMode || "owner"],
    ["AGENT_LLM_PROVIDER", "ollama"],
    ["AGENT_LLM_PRIVACY_MODE", "strict-local"],
    ["OLLAMA_BASE_URL", "http://127.0.0.1:11434"],
    ["OLLAMA_MODEL", opts.model || localMacDeployConfig.defaultModel],
    ["AGENT_DATA_MODE", "api"],
    ["STOCKS_API_URL", opts.stocksApiUrl || "http://127.0.0.1:3001"],
    ["AGENT_BROKER_MODE", opts.brokerMode || "paper-local"],
    ["AGENT_ALLOW_ORDER_PLACEMENT", allowOrderPlacement ? "true" : "false"],
    [
      "AGENT_SCHEDULE_INTERVAL_MINUTES",
      String(opts.intervalMinutes || localMacDeployConfig.scheduleIntervalMinutes),
    ],
    ["AGENT_AUDIT_LOG_DIR", opts.logDir],
    ["PATH", LAUNCHD_PATH],
  ];
}

/**
 * Generates the macOS `launchd` plist XML for `@buydy/app-agent-cron`
 * with zero inbound listening ports and strict loopback LLM/IBKR settings.
 *
 * @param {{
 *   nodeBinPath: string,
 *   workingDirectory?: string,
 *   scriptPath?: string,
 *   logDir: string,
 *   label?: string,
 *   model?: string,
 *   stocksApiUrl?: string,
 *   brokerMode?: string,
 *   intervalMinutes?: number,
 *   allowOrderPlacement?: boolean,
 *   forwardedEnv?: Record<string, string>,
 * }} opts
 */
export function buildTraderLaunchAgentPlist(opts) {
  const baseEnv = traderBaseEnv(opts);
  const baseKeys = new Set(baseEnv.map(([key]) => key));
  const forwarded = opts.forwardedEnv || {};
  const extraEnv = localMacAgentEnvForwardKeys
    .filter((key) => !baseKeys.has(key) && forwarded[key])
    .map((key) => [key, forwarded[key]]);

  return buildLaunchAgentPlist({
    label: opts.label || AGENT_PROFILES.live.launchdLabel,
    workingDirectory: opts.workingDirectory || agentHomeDir,
    programArguments: [
      opts.nodeBinPath,
      "--import",
      opts.ownerBootPath ||
        path.resolve(packageRoot, "../../packages/server/se-agent-owner/src/boot.js"),
      opts.scriptPath || path.join(packageRoot, "src", "main.js"),
    ],
    env: [...baseEnv, ...extraEnv],
    stdoutPath: path.join(opts.logDir, "trader-daemon.stdout.log"),
    stderrPath: path.join(opts.logDir, "trader-daemon.stderr.log"),
  });
}
