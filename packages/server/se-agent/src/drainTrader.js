import { pauseAgent, readControl } from "./supervisorControl.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Pause the customer trader and wait until it reports paused, or the timeout.
 * The trader marks status paused on the next beforeTick after the current cycle ends.
 */
export async function drainTrader(options = {}) {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const dir = options.dir;
  const wait = options.sleep || sleep;
  pauseAgent(dir);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const control = readControl(dir);
    if (control.paused === true && control.status === "paused") {
      return { ok: true, control };
    }
    await wait(options.intervalMs ?? 200);
  }
  return { ok: false, reason: "drain_timeout", control: readControl(dir) };
}
