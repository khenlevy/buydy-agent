#!/usr/bin/env node
import logger from "@buydy/se-logger";
import { agentTraderLogDir, markTraderStatus, readControl } from "@buydy/se-agent";
import { agentHome, resolveAgentDeployMode } from "@buydy/se-agent-profile";
import { unloadOllamaModel } from "@buydy/se-ollama";
import {
  assertCustomerBrokerProfile,
  bootCustomerProcess,
  reloadCustomerAgentToken,
} from "./customerEnv.js";
import { bootAgentProfile } from "./security/agentLaunchProfile.js";
import { startAgentTraderScheduler } from "./startAgentTraderScheduler.js";

bootCustomerProcess(process.env);
resolveAgentDeployMode(process.env);
assertCustomerBrokerProfile(process.env);
bootAgentProfile(process.env, agentHome());

/** Trader status while no Buydy agent token is saved. */
const WAITING_FOR_BUYDY = "waiting for Buydy connection";

const dir = agentTraderLogDir();
// The model stays resident between cycles. When the trader goes idle (paused, or waiting for a
// token) we unload it once so RAM and CPU drop; running again reloads it on the next cycle.
let modelResident = true;
async function releaseModelWhileIdle() {
  if (!modelResident) return;
  modelResident = false;
  const result = await unloadOllamaModel({ env: process.env });
  logger.business("[customer-trader] idle, released the local model", {
    action: "customerTraderModelUnloaded",
    reason: result.unloaded ? "idle_unload" : result.reason || "ollama_unreachable",
  });
}

const scheduler = startAgentTraderScheduler({
  beforeTick: async () => {
    reloadCustomerAgentToken(process.env);
    // Every market read needs the Buydy agent token. Without one a cycle would only burn the
    // local model, so the trader waits until Buydy Login saves it.
    if (!String(process.env.STOCKS_AGENT_ACCESS_TOKEN || "").trim()) {
      markTraderStatus(WAITING_FOR_BUYDY, dir);
      await releaseModelWhileIdle();
      return false;
    }
    const control = readControl(dir);
    if (control.paused) {
      markTraderStatus("paused", dir);
      await releaseModelWhileIdle();
      return false;
    }
    modelResident = true;
    markTraderStatus("running", dir);
    return true;
  },
});

// Pause must take effect without waiting out the running cycle, which can be minutes. A short
// watcher interrupts the in-flight cycle (a clean stop, no partial orders) and unloads the model,
// so RAM and CPU drop within seconds of a pause.
const pauseWatch = setInterval(() => {
  try {
    if (!readControl(dir).paused) return;
    scheduler.interruptCycle?.();
    void releaseModelWhileIdle();
  } catch {
    // A transient control-file read keeps the trader running; the next tick re-checks.
  }
}, 2_000);
pauseWatch.unref?.();

function shutdown(signal) {
  clearInterval(pauseWatch);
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
