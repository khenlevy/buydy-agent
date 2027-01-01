#!/usr/bin/env node
import logger from "@buydy/se-logger";
import { installHttpAgentState } from "@buydy/se-agent";
import { agentApiHeaders } from "./security/agentApiHeaders.js";
import { agentHome, resolveAgentDeployMode } from "@buydy/se-agent-profile";
import { assertCustomerBrokerProfile, bootCustomerProcess } from "./customerEnv.js";
import { createCustomerBlockedStatus } from "./customerTradingGate.js";
import { bootAgentProfile } from "./security/agentLaunchProfile.js";
import { startAgentTraderScheduler } from "./startAgentTraderScheduler.js";
import { startPortfolioRefreshLoop } from "./portfolioRefreshLoop.js";
import { createTraderPauseGate } from "./traderPauseGate.js";

bootCustomerProcess(process.env);
resolveAgentDeployMode(process.env);
assertCustomerBrokerProfile(process.env);
bootAgentProfile(process.env, agentHome());
installHttpAgentState({
  baseUrl: process.env.STOCKS_API_URL,
  // Read per request: Buydy Login can save the token after the trader started.
  headers: () => agentApiHeaders(process.env),
});

const gate = createTraderPauseGate({
  blockedStatus: createCustomerBlockedStatus({ env: process.env }),
});
const scheduler = startAgentTraderScheduler({
  beforeTick: gate.beforeTick,
  onCycleEnd: gate.onCycleEnd,
});
const stopPauseWatch = gate.watch(scheduler);
// The portfolio page refreshes on its own, so it fills in while trading waits or is paused.
const portfolioLoop = startPortfolioRefreshLoop();

function shutdown(signal) {
  stopPauseWatch();
  portfolioLoop.stop();
  logger.business(`[customer-trader] ${signal} received, stopping scheduler`);
  Promise.resolve(scheduler.stop())
    .catch((err) => {
      logger.business("[customer-trader] stop failed", {
        action: "customerTraderStopFailed",
        reason: "scheduler_stop_failed",
        error: err?.message || String(err),
      });
    })
    .finally(() => process.exit(0));
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
