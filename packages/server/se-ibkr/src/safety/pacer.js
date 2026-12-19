import { ibkrError } from "../shared/ibkrError.js";
import { sleepMs } from "../shared/sleepMs.js";
import { IBKR_GLOBAL_MAX_REQ_PER_SEC, IBKR_GLOBAL_MIN_SPACING_MS } from "./constants.js";
import { resolveIbkrEndpointPacingRule } from "./endpointPacing.js";

/** An endpoint wait longer than this is refused instead of slept through. */
const MAX_ENDPOINT_WAIT_MS = 15_000;
const RATE_WINDOW_MS = 1_000;
const RATE_WINDOW_SLACK_MS = 1_005;
const DEFAULT_MAX_QUEUE_DEPTH = 16;

function resolvePacerSettings(options) {
  return {
    minGlobalSpacingMs:
      options.minGlobalSpacingMs !== undefined
        ? Math.max(0, Number(options.minGlobalSpacingMs) || 0)
        : IBKR_GLOBAL_MIN_SPACING_MS,
    maxReqPerSec:
      options.maxReqPerSec !== undefined
        ? Math.max(1, Number(options.maxReqPerSec) || IBKR_GLOBAL_MAX_REQ_PER_SEC)
        : IBKR_GLOBAL_MAX_REQ_PER_SEC,
    enableEndpointPacing: options.enableEndpointPacing !== false,
    maxQueueDepth:
      Number(options.maxQueueDepth) > 0 ? Number(options.maxQueueDepth) : DEFAULT_MAX_QUEUE_DEPTH,
    nowFn: options.nowFn || (() => Date.now()),
    sleepFn: options.sleepFn || sleepMs,
  };
}

/**
 * Serialized FIFO request mutex + rate pacer for IBKR Client Portal Gateway.
 * - Guarantees zero concurrent bursts.
 * - Allows multi-step atomic sequences (`runExclusive`) so `/iserver/account/{id}/orders`
 *   followed by `/iserver/reply/{replyId}` is never interleaved with `/tickle` or reads
 *   (interleaving cancels the order and triggers HTTP 503 per IBKR documentation).
 * - Enforces <= 5 req/sec globally and IBKR per-endpoint minimums (e.g. 5.5s on `/iserver/account/orders`).
 *
 * @param {{
 *   minGlobalSpacingMs?: number,
 *   maxReqPerSec?: number,
 *   enableEndpointPacing?: boolean,
 *   maxQueueDepth?: number,
 *   nowFn?: () => number,
 *   sleepFn?: (ms: number) => Promise<void>,
 * }} [options]
 */
export function createIbkrPacer(options = {}) {
  const { minGlobalSpacingMs, maxReqPerSec, enableEndpointPacing, maxQueueDepth, nowFn, sleepFn } =
    resolvePacerSettings(options);

  let tail = Promise.resolve();
  let queuedCount = 0;
  let lastGlobalAt = 0;
  /** @type {number[]} */
  const recentTimestamps = [];
  /** @type {Map<string, number>} */
  const lastByBucket = new Map();

  /** GETs and `/tickle` (any method) use the endpoint table; other writes are unpaced per endpoint. */
  function resolveRule(apiPath, upperMethod) {
    if (enableEndpointPacing && (upperMethod === "GET" || apiPath === "/tickle")) {
      return resolveIbkrEndpointPacingRule(apiPath);
    }
    return { bucket: `write:${apiPath}`, minIntervalMs: 0 };
  }

  function globalWaitMs(now) {
    let waitMs = 0;
    if (minGlobalSpacingMs > 0 && lastGlobalAt > 0) {
      waitMs = Math.max(waitMs, lastGlobalAt + minGlobalSpacingMs - now);
    }
    while (recentTimestamps.length > 0 && now - recentTimestamps[0] >= RATE_WINDOW_MS) {
      recentTimestamps.shift();
    }
    if (recentTimestamps.length >= maxReqPerSec) {
      waitMs = Math.max(waitMs, recentTimestamps[0] + RATE_WINDOW_SLACK_MS - now);
    }
    return waitMs;
  }

  function endpointWaitMs(rule, now, upperMethod, apiPath) {
    if (!(rule.minIntervalMs > 0)) return 0;
    const prevBucketAt = lastByBucket.get(rule.bucket) || 0;
    if (!(prevBucketAt > 0)) return 0;
    const endpointWait = prevBucketAt + rule.minIntervalMs - now;
    if (endpointWait > MAX_ENDPOINT_WAIT_MS) {
      throw ibkrError(
        `IBKR pacing guard blocked ${upperMethod} ${apiPath}: endpoint requires ${Math.ceil(endpointWait / 1000)}s cooldown before next call.`,
        "IBKR_PACING_COOLDOWN",
        429
      );
    }
    return endpointWait;
  }

  async function paceBeforeRequest(apiPath, method = "GET") {
    const upperMethod = String(method || "GET").toUpperCase();
    const rule = resolveRule(apiPath, upperMethod);
    const now = nowFn();
    const waitMs = Math.max(globalWaitMs(now), endpointWaitMs(rule, now, upperMethod, apiPath));
    if (waitMs > 0) {
      await sleepFn(waitMs);
    }
    const sentAt = nowFn();
    lastGlobalAt = sentAt;
    recentTimestamps.push(sentAt);
    if (rule.minIntervalMs > 0) {
      lastByBucket.set(rule.bucket, sentAt);
    }
  }

  async function pacedStep(apiPath, method, stepFn) {
    await paceBeforeRequest(apiPath, method);
    return stepFn();
  }

  function releaseSlot() {
    queuedCount = Math.max(0, queuedCount - 1);
  }

  /**
   * Run an async block with exclusive access to the gateway connection.
   * Inside `fn`, call `pacedStep(apiPath, method, stepFn)` for each HTTP call.
   */
  function runExclusive(fn) {
    if (queuedCount >= maxQueueDepth) {
      return Promise.reject(
        ibkrError(
          `IBKR request queue depth (${queuedCount}) exceeded safety ceiling (${maxQueueDepth}); refusing to queue more requests.`,
          "IBKR_QUEUE_OVERFLOW",
          429
        )
      );
    }
    queuedCount += 1;
    // Run after the previous block whether it resolved or rejected.
    const runFn = () => fn(pacedStep);
    const run = tail.then(runFn, runFn);
    tail = run.then(releaseSlot, releaseSlot);
    return run;
  }

  function schedule(apiPath, method, stepFn) {
    return runExclusive((step) => step(apiPath, method, stepFn));
  }

  return {
    runExclusive,
    schedule,
    getQueuedCount: () => queuedCount,
  };
}
