// Writes the trader LaunchAgent plist from the hydrated env, keeping an installed dev profile on release.

import fs from "node:fs";
import path from "node:path";
import { localMacAgentEnvForwardKeys, localMacDeployConfig } from "../../../deployConfig.js";
import {
  assertBrokerProfilePinned,
  hydrateAgentConfigEnv,
} from "../../security/ensureAgentSshTunnel.js";
import { buildTraderLaunchAgentPlist } from "./launchAgentPlists.js";
import { normalizeLaunchNodeEnv, requestedOllamaModel } from "./localMacEnv.js";
import { agentLogDir, launchAgentPlistPath, agentHomeDir } from "./localMacPaths.js";
import { traderLaunchdLabel } from "../../security/agentLaunchProfile.js";

/** The plist of this env's profile (legacy env: the live label). */
export function traderLaunchAgentPlistPath(env = process.env) {
  return launchAgentPlistPath(traderLaunchdLabel(env, agentHomeDir));
}

/** `<string>` value stored under `<key>name</key>` in plist text, trimmed and lower-cased ("" when absent). */
/** `buildTraderLaunchAgentPlist` options from env (creates the log dir). */
function traderPlistOptsFromEnv(env = process.env) {
  const logDir = agentLogDir(env);
  fs.mkdirSync(logDir, { recursive: true });
  return {
    nodeBinPath: process.execPath,
    label: traderLaunchdLabel(env, agentHomeDir),
    logDir,
    nodeEnv: normalizeLaunchNodeEnv(env.NODE_ENV),
    deployMode: env.AGENT_DEPLOY_MODE || "owner",
    model: requestedOllamaModel(env),
    stocksApiUrl: env.STOCKS_API_URL || "http://127.0.0.1:3001",
    brokerMode: env.AGENT_BROKER_MODE || "paper-local",
    allowOrderPlacement: env.AGENT_ALLOW_ORDER_PLACEMENT,
    intervalMinutes:
      Number(env.AGENT_SCHEDULE_INTERVAL_MINUTES) || localMacDeployConfig.scheduleIntervalMinutes,
    forwardedEnv: Object.fromEntries(
      localMacAgentEnvForwardKeys.filter((key) => env[key]).map((key) => [key, String(env[key])])
    ),
  };
}

/** Hydrate + pin the broker profile, then write the trader plist. Returns its path. */
export function writeTraderLaunchAgentPlist(env = process.env) {
  hydrateAgentConfigEnv(env);
  assertBrokerProfilePinned(env);
  const plistPath = traderLaunchAgentPlistPath(env);
  fs.mkdirSync(path.dirname(plistPath), { recursive: true });
  fs.writeFileSync(plistPath, buildTraderLaunchAgentPlist(traderPlistOptsFromEnv(env)), "utf8");
  return plistPath;
}
