#!/usr/bin/env node
/* eslint-env node */
import logger from "@buydy/se-logger";
import { resolveAgentDeployMode } from "@buydy/se-agent-profile";
import {
  assertBrokerProfilePinned,
  hydrateAgentConfigEnv,
} from "./security/ensureAgentSshTunnel.js";
import { ensureAgentServiceToken } from "./security/ensureAgentServiceToken.js";
import { bootAgentProfile } from "./security/agentLaunchProfile.js";
import { agentHomeDir } from "./deploy/releaseLocalMac/localMacPaths.js";
import { startAgentTraderScheduler } from "./startAgentTraderScheduler.js";

const serviceToken = ensureAgentServiceToken();
if (serviceToken.status !== "present") {
  logger.business("[agent] service-token", { status: serviceToken.status });
}
try {
  hydrateAgentConfigEnv(process.env);
  resolveAgentDeployMode(process.env);
  assertBrokerProfilePinned(process.env);
  bootAgentProfile(process.env, agentHomeDir);
} catch (err) {
  // Fail closed: a profile that disagrees with its env or storage never starts a cycle.
  logger.business("[app-agent-cron] refused to start", {
    action: err?.action || "agentStartRefused",
    reason: err?.reason || err?.code || "start_guard_failed",
    profile: err?.details?.profile || null,
    error: err?.message ?? String(err),
    details: err?.details,
  });
  process.exit(1);
}

const scheduler = startAgentTraderScheduler();

function shutdown(signal) {
  logger.business(`[app-agent-cron] ${signal} received, stopping scheduler`);
  const settled = Promise.resolve(scheduler.stop()).catch(() => {});
  const limit = new Promise((resolve) => {
    setTimeout(resolve, 25_000);
  });
  Promise.race([settled, limit]).finally(() => {
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
