// Close guard: how many minutes before a market's close a buy still starts a read.

export const DEFAULT_CLOSE_GUARD_MINUTES = 10;

/**
 * Time-left branch for one market. The caller passes only the minutes and the threshold.
 * `proceed` continues. `skip_read` does not start a new read. `closed` refuses the buy.
 *
 * @param {number|null} minutesRemaining
 * @param {number} [thresholdMinutes]
 */
export function decideCloseGuard(minutesRemaining, thresholdMinutes = DEFAULT_CLOSE_GUARD_MINUTES) {
  const threshold = Number(thresholdMinutes);
  const limit =
    Number.isFinite(threshold) && threshold > 0 ? threshold : DEFAULT_CLOSE_GUARD_MINUTES;
  if (minutesRemaining == null || minutesRemaining === "") {
    return { minutesRemaining: null, action: "proceed" };
  }
  const minutes = Number(minutesRemaining);
  if (!Number.isFinite(minutes)) return { minutesRemaining: null, action: "proceed" };
  if (minutes <= 0) return { minutesRemaining: minutes, action: "closed" };
  if (minutes < limit) return { minutesRemaining: minutes, action: "skip_read" };
  return { minutesRemaining: minutes, action: "proceed" };
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveCloseGuardMinutes(env = process.env) {
  const n = Number(env?.AGENT_CLOSE_GUARD_MINUTES);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_CLOSE_GUARD_MINUTES;
}
