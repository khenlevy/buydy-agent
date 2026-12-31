import { customerHealthChecks } from "./customerHealth.js";

const REFRESH_MS = 5_000;
/** A check that takes longer than this shows as loading again, not as its last answer. */
const SLOW_MS = 3_000;

/**
 * The customer health for a page that must answer at once. `read()` never waits: it returns each
 * check's last answer, starts the checks that are due, and lists in `checking` those that have no
 * answer yet or are taking long.
 *
 * @param {{ env?: NodeJS.ProcessEnv, checks?: Record<string, () => Promise<object>>, now?: () => number }} [options]
 */
export function createHealthMonitor({ env = process.env, checks, now = Date.now } = {}) {
  const run = checks || customerHealthChecks(env);
  const state = Object.fromEntries(Object.keys(run).map((name) => [name, {}]));

  function start(name) {
    const startedAt = now();
    const settle = (answer) => {
      // An answer asked for before `recheck` is about the old setting.
      if (state[name].startedAt !== startedAt) return;
      state[name] = { answer: answer ?? state[name].answer, settledAt: now() };
    };
    state[name] = { ...state[name], startedAt };
    Promise.resolve()
      .then(run[name])
      .then(settle, () => settle(null));
  }

  function read() {
    const health = {};
    const checking = {};
    for (const name of Object.keys(run)) {
      const { startedAt, settledAt } = state[name];
      if (startedAt === undefined && !(now() - settledAt < REFRESH_MS)) start(name);
      const check = state[name];
      const slow = check.startedAt !== undefined && now() - check.startedAt > SLOW_MS;
      checking[name] = !check.answer || slow;
      Object.assign(health, check.answer);
    }
    return { ...health, checking };
  }

  /** The setting behind a check changed: forget its answer and ask again. */
  function recheck(name) {
    state[name] = {};
    start(name);
  }

  return { read, recheck };
}
