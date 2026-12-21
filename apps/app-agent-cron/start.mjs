#!/usr/bin/env node
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluateLiveTradingGate,
  markTraderStatus,
  startControl,
} from "@buydy/se-agent";
import {
  agentHome,
  agentTracePort,
  customerCodeRoot,
  resolveAgentProfile,
} from "@buydy/se-agent-profile";
import { assertCustomerPreflight } from "./src/customerPreflight.js";
import { bootCustomerProcess } from "./src/customerEnv.js";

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
  throw new Error(
    `The local UI did not answer http://127.0.0.1:${port}/api/health.`,
  );
}

/** One actionable sentence for the first reason the live gate refused. */
const LIVE_GATE_STEPS = Object.freeze({
  ibkr_account_missing:
    "Set IBKR_ACCOUNT_ID in .env to your IBKR live account (it starts with U), then yarn start again.",
  ibkr_account_is_paper:
    "IBKR_ACCOUNT_ID is a paper account (DU or DF). Set it to your IBKR live account (it starts with U), then yarn start again.",
  order_placement_off: "Set AGENT_ALLOW_ORDER_PLACEMENT=true in .env, then yarn start again.",
  ibkr_trading_mode_not_live: "Set IBKR_TRADING_MODE=live in .env, then yarn start again.",
});

export function liveGateSentence(reasons = [], realMoney = true) {
  if (!realMoney) {
    return "This .env is set up for paper trading. Copy the trading lines from .env.example (AGENT_BROKER_MODE=ibkr-live, IBKR_TRADING_MODE=live, AGENT_ALLOW_ORDER_PLACEMENT=true) and set your IBKR live account, then yarn start again.";
  }
  const first = reasons.find((reason) => LIVE_GATE_STEPS[reason]);
  if (first) return LIVE_GATE_STEPS[first];
  return `Live trading is not armed (${reasons.join(", ") || "live_gate_refused"}). Check .env against .env.example, then yarn start again.`;
}

export async function runSupervisor(options = {}) {
  bootCustomerProcess(process.env);
  const profile = resolveAgentProfile(process.env).name;
  if (profile === "live") {
    const gate = evaluateLiveTradingGate(process.env);
    if (!gate.armed) {
      throw new Error(liveGateSentence(gate.reasons, gate.realMoney));
    }
  }
  await (options.preflight || assertCustomerPreflight)(process.env);

  const port = agentTracePort(process.env);
  const spawnChild =
    options.spawnChild ||
    ((script) =>
      spawn(process.execPath, [script], {
        env: process.env,
        stdio: "inherit",
      }));

  const web = spawnChild(
    checkoutPath("apps", "app-agent-web", "src", "agentServer.js"),
  );
  await (options.waitForHealth || waitForHealth)(port);

  const trader = spawnChild(
    checkoutPath("apps", "app-agent-cron", "src", "customerTrader.js"),
  );
  startControl(profile);

  let stopping = false;
  async function shutdown(reason) {
    if (stopping) return;
    stopping = true;
    process.stderr.write(`Stopping (${reason}).\n`);
    await waitForExit(trader, 8_000);
    await waitForExit(web, 8_000);
  }

  trader.once("exit", (code) => {
    if (!stopping && code) markTraderStatus("error");
  });

  const onSignal = (signal) => {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    shutdown(signal).finally(() => process.exit(0));
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  return { port, web, trader, shutdown };
}

const invoked =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  runSupervisor().catch((err) => {
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(1);
  });
}
