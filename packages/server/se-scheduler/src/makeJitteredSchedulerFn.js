import { jitterMs } from "./jitterMs.js";

/**
 * One tick at a time. If a tick is still running when the next delay ends, that tick is skipped.
 * Each delay is baseIntervalMs with jitter, unless the tick returns nextCycleDelayMs.
 *
 * @param {Object} options
 * @param {() => Promise<unknown>} options.tick
 * @param {number} options.baseIntervalMs
 * @param {number} [options.jitterPct] default 15
 * @param {{ info?: Function, warn?: Function, error?: Function, business?: Function }} [options.logger]
 * @returns {{ start: () => void, stop: () => Promise<void>|void, isRunning: () => boolean }}
 */
export function makeJitteredSchedulerFn(options) {
  const { tick, baseIntervalMs, jitterPct, logger = console } = options;
  if (typeof tick !== "function" || !(baseIntervalMs > 0)) {
    throw new Error("makeJitteredSchedulerFn: tick and positive baseIntervalMs required");
  }

  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let running = false;
  let stopped = false;
  let nextDelayMs = null;
  /** @type {Array<() => void>} */
  let idleWaiters = [];

  function notifyIdle() {
    if (running) return;
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  async function runTick() {
    if (running) {
      logger.warn?.("scheduler tick overlap skipped", {
        action: "schedulerTickOverlapSkipped",
      });
      scheduleNext();
      return;
    }
    running = true;
    try {
      const result = await tick();
      const delay = Number(result?.nextCycleDelayMs);
      nextDelayMs = Number.isFinite(delay) && delay > 0 ? delay : null;
    } catch (err) {
      nextDelayMs = null;
      logger.error?.("scheduler tick failed", {
        action: "schedulerTickFailed",
        reason: "scheduler_tick_failed",
        error: String(err?.message ?? err),
      });
    } finally {
      running = false;
      notifyIdle();
      scheduleNext();
    }
  }

  function scheduleNext() {
    if (stopped) return;
    const nextMs = jitterMs(nextDelayMs || baseIntervalMs, jitterPct);
    timer = setTimeout(() => void runTick(), nextMs);
  }

  return {
    start() {
      if (timer != null) return;
      stopped = false;
      void runTick();
    },
    stop() {
      stopped = true;
      if (timer != null) {
        clearTimeout(timer);
        timer = null;
      }
      if (!running) return Promise.resolve();
      return new Promise((resolve) => {
        idleWaiters.push(resolve);
      });
    },
    isRunning: () => running,
  };
}
