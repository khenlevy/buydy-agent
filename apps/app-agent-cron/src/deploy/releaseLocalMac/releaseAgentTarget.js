// Release orchestration for the local Mac (the only target): Ollama, plist, verify, start; full launchd teardown.

import fs from "node:fs";
import logger from "@buydy/se-logger";
import { checkOllamaHealth } from "@buydy/se-ollama";
import { localMacDeployConfig } from "../../../deployConfig.js";
import { verifyZeroInboundPosture } from "../../security/verifyZeroInboundPosture.js";
import {
  ALL_TRADER_LAUNCHD_LABELS,
  traderLaunchdLabel,
} from "../../security/agentLaunchProfile.js";
import { isLaunchAgentLoaded, unloadLaunchAgent } from "./launchctl.js";
import { requestedOllamaModel } from "./localMacEnv.js";
import {
  agentLogDir,
  sharedProcessLogDir,
  launchAgentPlistPath,
  launchAgentsDir,
  agentHomeDir,
} from "./localMacPaths.js";
import { verifyLocalLoopbackSocketBindings } from "./loopbackSockets.js";
import { ensureOllamaInstalled } from "./ollamaBinary.js";
import { pullOllamaModel, startLoopbackOllama } from "./ollamaDaemon.js";
import { writeTraderLaunchAgentPlist } from "./traderLaunchAgent.js";
import { startTraderSchedulerTimers } from "./traderTimers.js";

/** The agent runs only on this Mac: any other AGENT_DEPLOY_TARGET is refused. */
function assertLocalTarget(env) {
  const target = String(env.AGENT_DEPLOY_TARGET || localMacDeployConfig.target)
    .trim()
    .toLowerCase();
  if (target !== localMacDeployConfig.target) {
    const err = new Error(`AGENT_DEPLOY_TARGET="${target}": the agent runs only on the local Mac.`);
    err.code = "AGENT_LOCAL_ONLY";
    err.reason = "agent_local_only";
    throw err;
  }
}

function assertMacPlatform() {
  if (process.platform !== "darwin") {
    throw new Error(`The agent runs only on the local Mac (found ${process.platform}).`);
  }
}

/** Rewrite the trader plist on the release profile and leave timers unloaded until verified. */
function refreshTraderPlist(env) {
  const label = traderLaunchdLabel(env, agentHomeDir);
  const traderPlistPath = launchAgentPlistPath(label);
  const timersWereRunning = isLaunchAgentLoaded(label);
  writeTraderLaunchAgentPlist(env);
  unloadLaunchAgent(traderPlistPath);
  return { traderPlistPath, timersWereRunning, timersRunning: isLaunchAgentLoaded(label) };
}

async function releaseLocalMac(env, options) {
  assertMacPlatform();
  const posture = verifyZeroInboundPosture({
    ...env,
    OLLAMA_HOST: localMacDeployConfig.ollamaBindHost,
    AGENT_LLM_PROVIDER: "ollama",
    OLLAMA_BASE_URL: `http://${localMacDeployConfig.ollamaBindHost}`,
  });

  const logDir = agentLogDir(env);
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(launchAgentsDir(), { recursive: true });

  const ollamaBinPath = ensureOllamaInstalled();
  const requestedModel = requestedOllamaModel(env);

  // 1. Write & load Ollama loopback LaunchAgent (detached daemon fallback for non-GUI sessions)
  const ollamaPlistPath = launchAgentPlistPath(localMacDeployConfig.ollamaServiceLabel);
  const health = await startLoopbackOllama({
    ollamaBinPath,
    logDir: sharedProcessLogDir(),
    plistPath: ollamaPlistPath,
    model: requestedModel,
  });

  // 2. Pull model if not yet present
  if (!options.skipModelPull && !health.hasRequestedModel) {
    pullOllamaModel(ollamaBinPath, requestedModel);
  }

  // 3. Write trader scheduler plist on the release profile (production unless --dev).
  let trader = refreshTraderPlist(env);

  // 4. Post-deploy verification (socket binding + model readiness)
  const socketCheck = verifyLocalLoopbackSocketBindings();
  const finalHealth = await checkOllamaHealth({
    baseUrl: `http://${localMacDeployConfig.ollamaBindHost}`,
    model: requestedModel,
  });

  const verified = Boolean(
    finalHealth.ok && socketCheck.ok && (options.skipModelPull || finalHealth.hasRequestedModel)
  );
  // 5. Start the trader on the same profile once verified (--no-start leaves it stopped).
  let started = null;
  if (verified && options.startTimers !== false) {
    started = startTraderSchedulerTimers(env);
    trader = { ...trader, timersRunning: started.timersRunning === true };
  }

  const summary = {
    target: "local-mac",
    ok: verified && (options.startTimers === false || started?.timersRunning === true),
    profile: { nodeEnv: env.NODE_ENV || "production", brokerMode: env.AGENT_BROKER_MODE || null },
    securityPosture: posture,
    socketCheck,
    ollamaHealth: finalHealth,
    launchAgents: { ollamaPlistPath, ...trader },
    logDir,
  };

  logger.business("[release:agent] local Mac release complete", summary);
  return summary;
}

/**
 * Releases `@buydy/app-agent-cron` + local Ollama engine to the active target:
 * - `local-mac` (default): installs/starts loopback Ollama, pulls `qwen3.5:9b`, writes the trader `launchd` plist
 *   on the release profile (production, `.env.production`; `--dev` for the `.env.dev` overlay) and starts the
 *   trader timers once verified (`startTimers: false` / `--no-start` leaves them stopped).
 *
 * @param {Object} [options]
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {boolean} [options.skipModelPull]
 * @param {boolean} [options.startTimers] default true
 */
export async function releaseAgentTarget(options = {}) {
  const env = options.env || process.env;
  assertLocalTarget(env);
  return releaseLocalMac(env, options);
}

/**
 * Unloads and removes local Mac `launchd` agents (`rollback` / `stop`).
 */
export function stopLocalMacAgentRelease() {
  const labels = [...ALL_TRADER_LAUNCHD_LABELS, localMacDeployConfig.ollamaServiceLabel];
  for (const label of labels) {
    const plistPath = launchAgentPlistPath(label);
    if (fs.existsSync(plistPath)) unloadLaunchAgent(plistPath);
  }
  return { stopped: labels };
}
