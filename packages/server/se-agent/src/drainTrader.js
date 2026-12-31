import { readControl, setUpdateHold } from "./supervisorControl.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Hold the customer trader for an update and wait until no cycle runs, or the timeout. The trader
 * marks a status other than `running` on the next beforeTick after the current cycle ends; a
 * trader that failed, or waits for setup, holds no cycle either, so an update can still repair it.
 * A timeout releases the hold and the trader carries on. The user's own pause is never touched.
 */
export async function drainTrader(options = {}) {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const dir = options.dir;
  const wait = options.sleep || sleep;
  setUpdateHold(true, dir);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const control = readControl(dir);
    if (control.draining === true && control.status !== "running") {
      return { ok: true, control };
    }
    await wait(options.intervalMs ?? 200);
  }
  return { ok: false, reason: "drain_timeout", control: setUpdateHold(false, dir) };
}
