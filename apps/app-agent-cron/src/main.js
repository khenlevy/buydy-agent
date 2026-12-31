#!/usr/bin/env node
/* eslint-env node */
import logger from "@buydy/se-logger";
import { readControl } from "@buydy/se-agent";
import { resolveAgentDeployMode } from "@buydy/se-agent-profile";
import {
  assertBrokerProfilePinned,
  hydrateAgentConfigEnv,
} from "./security/ensureAgentSshTunnel.js";
import { ensureAgentServiceToken } from "./security/ensureAgentServiceToken.js";
import { bootAgentProfile } from "./security/agentLaunchProfile.js";
import { agentHomeDir } from "./deploy/releaseLocalMac/localMacPaths.js";
import { startAgentTraderScheduler } from "./startAgentTraderScheduler.js";
import { startPortfolioRefreshLoop } from "./portfolioRefreshLoop.js";
import { startOwnerTray } from "./ownerTray.js";
import { createTraderPauseGate } from "./traderPauseGate.js";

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

// Pause and Start in the menu bar work here as on a client install.
const gate = createTraderPauseGate();
if (readControl().paused) {
  // A pause outlives a restart on purpose. Say so, so a quiet trader is never a mystery.
  logger.business(
    "[app-agent-cron] started paused from the menu bar; Start resumes it",
    {
      action: "traderStartedPaused",
      reason: "menu_paused",
    },
  );
}
const scheduler = startAgentTraderScheduler({
  beforeTick: gate.beforeTick,
  onCycleEnd: gate.onCycleEnd,
});
const stopPauseWatch = gate.watch(scheduler);
// The portfolio page refreshes on its own, so it fills in while trading waits or is paused.
const portfolioLoop = startPortfolioRefreshLoop();
// The icon is up for as long as this trader runs.
const tray = startOwnerTray(process.env);

function shutdown(signal) {
  logger.business(`[app-agent-cron] ${signal} received, stopping scheduler`);
  stopPauseWatch();
  portfolioLoop.stop();
  tray.stop();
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
