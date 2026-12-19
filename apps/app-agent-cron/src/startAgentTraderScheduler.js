import { makeJitteredSchedulerFn } from "@buydy/se-scheduler";
import logger from "@buydy/se-logger";
import { rotateAgentLogs } from "./audit/rotateAgentLogs.js";
import { parseAgentScheduleIntervalMs } from "./parseAgentScheduleIntervalMs.js";
import { runTraderCycle } from "./runTraderCycle.js";
import { resolveIbkrGatewayPaths } from "./security/resolveIbkrGatewayPaths.js";
import { startIbkrSessionKeepalive } from "./security/startIbkrSessionKeepalive.js";
import { verifyZeroInboundPosture } from "./security/verifyZeroInboundPosture.js";

/**
 * Starts the zero-inbound agent trader scheduler using `makeJitteredSchedulerFn`
 * from `@buydy/se-scheduler`.
 *
 * Benefits of `makeJitteredSchedulerFn`:
 * - Single-flight overlap protection: if an LLM + IBKR cycle takes longer than the interval,
 *   overlapping ticks are skipped (never double-ordering).
 * - Per-tick randomized jitter to avoid predictable burst load.
 * - Clean `.stop()` lifecycle handle for tests and `SIGTERM` / `SIGINT` shutdown.
 *
 * @param {Object} [options]
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {number} [options.baseIntervalMs]
 * @param {number} [options.jitterPct]
 * @param {() => Promise<unknown>} [options.tickFn]
 * @param {typeof logger} [options.logger]
 * @returns {{ stop: () => void, isRunning: () => boolean, baseIntervalMs: number }}
 */
export function startAgentTraderScheduler(options = {}) {
  const env = options.env || process.env;
  const log = options.logger || logger;
  const securityPosture = verifyZeroInboundPosture(env);
  const continuous = String(env.AGENT_RUN_MODE || "continuous").trim() !== "interval";
  const settleMs = 5_000;
  const baseIntervalMs = continuous
    ? settleMs
    : options.baseIntervalMs || parseAgentScheduleIntervalMs(env);
  const jitterPct = continuous ? 0 : (options.jitterPct ?? 5);

  const abort = new AbortController();
  const brokerMode = String(env.AGENT_BROKER_MODE || "").toLowerCase();
  const keepalive = brokerMode.startsWith("ibkr")
    ? startIbkrSessionKeepalive({ env, logger: log })
    : {
        stop() {},
        notifyAuthenticated() {},
        requestRecover() {},
        onRecovered() {
          return () => {};
        },
      };
  if (brokerMode.startsWith("ibkr") && typeof keepalive.onRecovered === "function") {
    keepalive.onRecovered(() => {
      log.business?.("[app-agent-cron] ibkr-session-restored", {
        autoLogin: false,
      });
    });
  }
  const tick =
    options.tickFn ||
    (async () => {
      const res = await runTraderCycle({
        env,
        signal: abort.signal,
        ibkrKeepalive: keepalive,
        onIbkrAuthenticated: () => keepalive.notifyAuthenticated(),
      });
      if (res?.ibkrReady === true && typeof keepalive.notifyAuthenticated === "function") {
        keepalive.notifyAuthenticated();
      }
      return res;
    });

  const sched = makeJitteredSchedulerFn({
    tick,
    baseIntervalMs,
    jitterPct,
    logger: log,
  });

  sched.start();

  const { logDir } = resolveIbkrGatewayPaths(env);
  const sweepLogs = () => {
    try {
      const { rotated } = rotateAgentLogs({ logDir });
      if (rotated.length) {
        log.business?.("[app-agent-cron] logs-rotated", { rotated });
      }
    } catch {
      /* log hygiene never stops trading */
    }
  };
  sweepLogs();
  const logSweepTimer = setInterval(sweepLogs, 60 * 60 * 1000);
  logSweepTimer.unref?.();

  log.business?.("[app-agent-cron] started", {
    action: "agentTraderSchedulerStarted",
    runMode: continuous ? "continuous" : "interval",
    baseIntervalMs,
    jitterPct,
    securityPosture,
  });

  return {
    stop: () => {
      clearInterval(logSweepTimer);
      keepalive.stop();
      abort.abort();
      return sched.stop();
    },
    isRunning: () => sched.isRunning(),
    baseIntervalMs,
  };
}
