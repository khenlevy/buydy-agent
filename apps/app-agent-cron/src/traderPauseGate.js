// Single job: decide before each cycle whether the trader runs, and free the model while it waits.
import logger from "@buydy/se-logger";
import { agentTraderLogDir, markTraderStatus, readControl } from "@buydy/se-agent";
import { unloadOllamaModel } from "@buydy/se-ollama";

const PAUSE_WATCH_MS = 2_000;

/**
 * The menu's Pause and Start, for every way the trader runs (the owner's launchd trader and a
 * client install). `blockedStatus` names a reason the trader must wait (a client without a Buydy
 * token), or returns null.
 *
 * @param {{ dir?: string, env?: NodeJS.ProcessEnv, blockedStatus?: () => string|null, unloadModel?: Function }} [options]
 */
export function createTraderPauseGate(options = {}) {
  const dir = options.dir || agentTraderLogDir();
  const env = options.env || process.env;
  const blockedStatus = options.blockedStatus || (() => null);
  const unloadModel = options.unloadModel || unloadOllamaModel;
  // The model stays resident between cycles. When the trader goes idle we unload it once so RAM
  // and CPU drop; running again reloads it on the next cycle.
  let modelResident = true;

  async function releaseModelWhileIdle() {
    if (!modelResident) return;
    modelResident = false;
    const result = await unloadModel({ env });
    logger.business("[agent-trader] idle, released the local model", {
      action: "traderModelUnloaded",
      reason: result?.unloaded ? "idle_unload" : result?.reason || "ollama_unreachable",
    });
  }

  async function beforeTick() {
    const blocked = blockedStatus();
    if (blocked) {
      markTraderStatus(blocked, dir);
      await releaseModelWhileIdle();
      return false;
    }
    const control = readControl(dir);
    if (control.paused || control.draining) {
      markTraderStatus("paused", dir);
      await releaseModelWhileIdle();
      return false;
    }
    modelResident = true;
    markTraderStatus("running", dir);
    return true;
  }

  /**
   * A pause interrupts the running cycle (a clean stop, no partial orders) within seconds instead
   * of waiting out a cycle that can take minutes. Returns the stop function.
   */
  function watch(scheduler) {
    const timer = setInterval(() => {
      try {
        const control = readControl(dir);
        if (!control.paused && !control.draining) return;
        scheduler.interruptCycle?.();
        void releaseModelWhileIdle();
      } catch {
        // A transient control-file read keeps the trader running; the next tick re-checks.
      }
    }, PAUSE_WATCH_MS);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  return { beforeTick, watch };
}
