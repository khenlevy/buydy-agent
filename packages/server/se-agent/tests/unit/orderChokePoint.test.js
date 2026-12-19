/**
 * Every real-money order write goes through one choke point: resolveBrokerAdapter builds the
 * broker, and guardRealMoneyAdapter re-checks evaluateLiveTradingGate before each write.
 * Characterization only: the gate's semantics are not changed here.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolveBrokerAdapter } from "../../src/execution/resolveBrokerAdapter.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ORDER_WRITE = /^(place|cancel|modify|replace|submit|confirm|close|flatten)/i;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : d.name.endsWith(".js") ? [p] : [];
  });
}

test("only resolveBrokerAdapter constructs a real broker adapter in agent runtime code", () => {
  const roots = [
    path.resolve(here, "../../src"),
    path.resolve(here, "../../../../../apps/app-agent-cron/src"),
  ];
  const offenders = roots
    .flatMap(walk)
    .filter((file) => !file.endsWith(path.join("execution", "resolveBrokerAdapter.js")))
    .filter((file) => /create(Ibkr|Bybit)BrokerAdapter\(/.test(fs.readFileSync(file, "utf8")));
  assert.deepEqual(offenders, []);
});

test("every order write on a live IBKR adapter is refused while the gate is not armed, before any HTTP", async () => {
  let calls = 0;
  const broker = resolveBrokerAdapter({
    brokerMode: "ibkr-live",
    env: {
      AGENT_BROKER_MODE: "ibkr-live",
      IBKR_TRADING_MODE: "live",
      IBKR_ACCOUNT_ID: "U1234567",
      IBKR_GATEWAY_URL: "https://127.0.0.1:5055",
      AGENT_ALLOW_ORDER_PLACEMENT: "false",
    },
    fetchFn: async () => {
      calls += 1;
      throw new Error("no network in tests");
    },
  });
  assert.equal(broker.realMoney, true);
  const writers = Object.keys(broker).filter(
    (k) => typeof broker[k] === "function" && ORDER_WRITE.test(k)
  );
  assert.deepEqual(writers.sort(), ["cancelOrder", "modifyStopOrder", "placeOrder"]);
  for (const method of writers) {
    await assert.rejects(
      () => broker[method]({ buydySymbol: "AAPL.US", side: "BUY", quantity: 1, limitPrice: 1 }),
      (err) => err.code === "LIVE_TRADING_NOT_ARMED",
      method
    );
  }
  assert.equal(calls, 0, "the gate refuses before the gateway is called");
});
