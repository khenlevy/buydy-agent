/* eslint-env node */
/**
 * Parses `AGENT_SCHEDULE_INTERVAL_MS` or `AGENT_SCHEDULE_INTERVAL_MINUTES`
 * into a safe positive integer millisecond interval (minimum 60 seconds, default 4 hours).
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {number} positive integer milliseconds
 */
export function parseAgentScheduleIntervalMs(env = process.env) {
  const DEFAULT_MS = 4 * 60 * 60 * 1000; // 4 hours
  const MIN_MS = 60 * 1000; // 1 minute minimum

  if (env.AGENT_SCHEDULE_INTERVAL_MS !== undefined && env.AGENT_SCHEDULE_INTERVAL_MS !== "") {
    const ms = Number(env.AGENT_SCHEDULE_INTERVAL_MS);
    if (Number.isFinite(ms) && ms >= MIN_MS) {
      return Math.floor(ms);
    }
  }

  if (
    env.AGENT_SCHEDULE_INTERVAL_MINUTES !== undefined &&
    env.AGENT_SCHEDULE_INTERVAL_MINUTES !== ""
  ) {
    const mins = Number(env.AGENT_SCHEDULE_INTERVAL_MINUTES);
    if (Number.isFinite(mins) && mins * 60_000 >= MIN_MS) {
      return Math.floor(mins * 60_000);
    }
  }

  return DEFAULT_MS;
}
