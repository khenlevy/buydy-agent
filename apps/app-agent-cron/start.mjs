#!/usr/bin/env node
import { spawn } from "node:child_process";
import path from "node:path";
import {
  ERROR_STATUS,
  evaluateLiveTradingGate,
  markSetupNeeded,
  markTraderStatus,
  readControl,
  startControl,
} from "@buydy/se-agent";
import { readUpdateStatus } from "@buydy/se-agent-update";
import {
  agentHome,
  agentTracePort,
  customerCodeRoot,
  resolveAgentProfile,
  isMainModule,
} from "@buydy/se-agent-profile";
import { assertCustomerPreflight } from "./src/customerPreflight.js";
import { bootCustomerProcess, hydrateCustomerEnv } from "./src/customerEnv.js";

function checkoutPath(...parts) {
  return path.join(customerCodeRoot() || agentHome(), ...parts);
}

function waitForExit(child, ms) {
  if (!child || child.exitCode != null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, ms);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

async function waitForHealth(port) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.status === 200) return;
    } catch {
      // The web child is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`The local UI did not answer http://127.0.0.1:${port}/api/health.`);
}

/** One actionable sentence for the first reason the live gate refused. */
const LIVE_GATE_STEPS = Object.freeze({
  ibkr_account_missing:
    "Enter your IBKR live account (it starts with U) on the agent page. The trader starts by itself.",
  ibkr_account_is_paper:
    "That IBKR account is a paper account (DU or DF). Enter your IBKR live account (it starts with U) on the agent page.",
  order_placement_off: "Set AGENT_ALLOW_ORDER_PLACEMENT=true in .env. The trader starts by itself.",
  ibkr_trading_mode_not_live: "Set IBKR_TRADING_MODE=live in .env. The trader starts by itself.",
});

export function liveGateSentence(reasons = [], realMoney = true) {
  if (!realMoney) {
    return "This .env is set up for paper trading. Copy the trading lines from .env.example (AGENT_BROKER_MODE=ibkr-live, IBKR_TRADING_MODE=live, AGENT_ALLOW_ORDER_PLACEMENT=true). The trader starts by itself.";
  }
  const first = reasons.find((reason) => LIVE_GATE_STEPS[reason]);
  if (first) return LIVE_GATE_STEPS[first];
  return `Live trading is not armed (${reasons.join(", ") || "live_gate_refused"}). Check .env against .env.example. The trader starts by itself.`;
}

const READY_POLL_MS = 5_000;
const RESTART_POLL_MS = 1_000;

/**
 * The one sentence that keeps the trader from starting, or null when it can start. `.env` is read
 * again each time, so an account saved on the agent page counts at once.
 */
export async function readinessProblem(env, preflight) {
  hydrateCustomerEnv(env);
  if (resolveAgentProfile(env).name === "live") {
    const gate = evaluateLiveTradingGate(env);
    if (!gate.armed) return liveGateSentence(gate.reasons, gate.realMoney);
  }
  try {
    await preflight(env);
  } catch (err) {
    return err?.message || String(err);
  }
  return null;
}

/**
 * Wait, with the agent page up, until the trader can start. Each new problem is shown as the
 * agent's status (orange "Setup needed" in the menu) and logged once.
 */
async function waitUntilReady(env, options) {
  const preflight = options.preflight || assertCustomerPreflight;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let shown = null;
  for (;;) {
    const problem = await readinessProblem(env, preflight);
    if (!problem) return;
    if (problem !== shown) {
      shown = problem;
      markSetupNeeded(problem);
      process.stderr.write(`${problem}\n`);
    }
    await sleep(options.readyPollMs ?? READY_POLL_MS);
  }
}

/**
 * A launcher older than the update hold drained the trader with the user's pause flag. Only that
 * one update may clear it; every other pause is the user's and stays.
 */
export function pausedByOlderLauncher(control, update) {
  return control.paused === true && control.draining !== true && update?.state === "updating";
}

export async function runSupervisor(options = {}) {
  bootCustomerProcess(process.env);
  const profile = resolveAgentProfile(process.env).name;

  const port = agentTracePort(process.env);
  const spawnChild =
    options.spawnChild ||
    ((script) =>
      spawn(process.execPath, [script], {
        env: process.env,
        stdio: "inherit",
      }));

  const web = spawnChild(checkoutPath("apps", "app-agent-web", "src", "agentServer.js"));
  await (options.waitForHealth || waitForHealth)(port);
  // The page is up first: setup (the IBKR account, Buydy sign-in) happens there.
  await waitUntilReady(process.env, options);

  startControl(profile, undefined, {
    clearPause: pausedByOlderLauncher(readControl(), readUpdateStatus()),
  });
  let stopping = false;
  let restartWatch = null;
  let trader = null;

  /** A trader that exits on an error stays down until the user's Start clears the error status. */
  function startTrader() {
    const child = spawnChild(checkoutPath("apps", "app-agent-cron", "src", "customerTrader.js"));
    trader = child;
    child.once("exit", (code, signal) => {
      if (stopping || !(code || signal)) return;
      markTraderStatus(ERROR_STATUS);
      restartWatch = setInterval(() => {
        if (stopping || readControl().status === ERROR_STATUS) return;
        clearInterval(restartWatch);
        startTrader();
      }, options.restartPollMs ?? RESTART_POLL_MS);
    });
  }
  startTrader();

  async function shutdown(reason) {
    if (stopping) return;
    stopping = true;
    clearInterval(restartWatch);
    process.stderr.write(`Stopping (${reason}).\n`);
    await waitForExit(trader, 8_000);
    await waitForExit(web, 8_000);
  }

  const onSignal = (signal) => {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    shutdown(signal).finally(() => process.exit(0));
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  return { port, web, shutdown };
}

const invoked = isMainModule(import.meta.url);
if (invoked) {
  runSupervisor().catch((err) => {
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(1);
  });
}
