import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  agentMenuItems,
  createBuydyTokenCheck,
  createHealthMonitor,
  readCustomerHealth,
  readTraderHeartbeat,
  writeTraderHeartbeat,
} from "../../src/index.js";

async function serve(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => server.close(),
  };
}

const ENV = {
  STOCKS_API_URL: "https://api.example",
  STOCKS_AGENT_ACCESS_TOKEN: "bdy_agt_a",
};
const answer = (status, code) => async () => new Response(JSON.stringify({ code }), { status });

test("the token check reports what Buydy answers, not that a token is saved", async () => {
  const check = (fetchFn, env = ENV) => createBuydyTokenCheck({ fetchFn })(env);
  assert.equal(await check(answer(200)), "valid");
  assert.equal(await check(answer(401, "agent_token_revoked")), "refused");
  assert.equal(await check(answer(401, "agent_token_expired")), "expired");
  assert.equal(await check(answer(502)), "unknown");
  assert.equal(
    await check(async () => {
      throw new Error("offline");
    }),
    "unknown"
  );
  assert.equal(await check(answer(200), { STOCKS_API_URL: ENV.STOCKS_API_URL }), "missing");
});

test("an answer is reused for 15 seconds and never for a new token", async () => {
  let calls = 0;
  let at = 0;
  const check = createBuydyTokenCheck({
    now: () => at,
    fetchFn: async () => {
      calls += 1;
      return new Response("{}", { status: 200 });
    },
  });
  await check(ENV);
  await check(ENV);
  assert.equal(calls, 1);
  await check({ ...ENV, STOCKS_AGENT_ACCESS_TOKEN: "bdy_agt_b" });
  assert.equal(calls, 2);
  at = 16_000;
  await check({ ...ENV, STOCKS_AGENT_ACCESS_TOKEN: "bdy_agt_b" });
  assert.equal(calls, 3);
});

test("each connection is green only when its service answers properly", async () => {
  let broken = false;
  const server = await serve((req, res) => {
    if (broken) {
      res.writeHead(502).end("bad gateway");
      return;
    }
    const auth = { authenticated: true, connected: true, competing: false };
    const body = req.url.startsWith("/api/tags")
      ? { models: [{ name: "qwen3.5:9b" }] }
      : { iserver: { authStatus: auth } };
    res.end(JSON.stringify(body));
  });
  const env = {
    STOCKS_API_URL: server.url,
    OLLAMA_BASE_URL: server.url,
    IBKR_GATEWAY_URL: server.url,
  };
  const lights = async (over = {}) => {
    const h = await readCustomerHealth({ ...env, ...over }, 1000);
    return [h.hostedApi, h.ollama, h.ollamaModel, h.ibkrGateway, h.ibkrLoggedIn];
  };
  try {
    assert.deepEqual(await lights(), [true, true, true, true, true]);
    broken = true;
    assert.deepEqual(await lights(), [false, false, false, true, false]);
    const dead = "http://127.0.0.1:1";
    assert.deepEqual(
      await lights({
        STOCKS_API_URL: dead,
        OLLAMA_BASE_URL: dead,
        IBKR_GATEWAY_URL: dead,
      }),
      [false, false, false, false, false]
    );
  } finally {
    server.close();
  }
});

test("Running is green only while the trader lives, its cycles work and Buydy accepts it", () => {
  const now = Date.now();
  const state = (over = {}) => {
    const [item] = agentMenuItems({
      control: { status: "running" },
      profileName: "live",
      buydyToken: "valid",
      heartbeat: { at: now, lastCycle: { ok: true, at: now } },
      brokerLoggedIn: true,
      ...over,
    });
    return [item.label, item.dot, item.enabled, item.status];
  };
  assert.deepEqual(state(), ["Buydy Logged In", "green", false, "Running (Live)"]);
  assert.deepEqual(state({ buydyToken: "refused" }), [
    "Buydy Login",
    "red",
    true,
    "Not trading: Buydy refused the saved sign-in",
  ]);
  assert.deepEqual(state({ buydyToken: "expired" }), [
    "Resume Agent",
    "red",
    true,
    "Frozen: your 3 free months have ended, so no new orders",
  ]);
  assert.equal(state({ buydyToken: "unknown" })[1], "orange");
  assert.deepEqual(
    [state({ control: { status: "starting" } })[1], state({ control: { status: "starting" } })[3]],
    ["blue", "Starting"]
  );
  assert.deepEqual(state({ heartbeat: { at: now - 61_000, lastCycle: null } }).slice(1), [
    "red",
    false,
    "The trader is not responding",
  ]);
  assert.deepEqual(state({ heartbeat: { at: now, lastCycle: { ok: false } } }).slice(1), [
    "orange",
    false,
    "Running (Live), but the last cycle failed",
  ]);
});

test("the heartbeat keeps the last cycle's result between beats", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-beat-"));
  assert.equal(readTraderHeartbeat(dir), null);
  writeTraderHeartbeat({ lastCycle: { ok: false, at: 1, error: "x" } }, dir);
  writeTraderHeartbeat({}, dir);
  assert.equal(readTraderHeartbeat(dir).lastCycle.ok, false);
  writeTraderHeartbeat({ lastCycle: null }, dir);
  assert.equal(readTraderHeartbeat(dir).lastCycle, null);
});

test("blue is only for loading: a check without an answer, or a change on its way", () => {
  const items = (over) =>
    agentMenuItems({
      control: { status: "running" },
      profileName: "live",
      buydyToken: "valid",
      heartbeat: { at: Date.now(), lastCycle: { ok: true } },
      brokerLoggedIn: true,
      ...over,
    });
  const [buydy, broker] = items({ checking: { buydyToken: true, broker: true } });
  assert.deepEqual([buydy.label, buydy.dot, buydy.enabled], ["Checking Buydy…", "blue", false]);
  assert.deepEqual([broker.label, broker.dot], ["Checking Broker…", "blue"]);
  const status = (over) => [items(over)[0].dot, items(over)[0].status];
  assert.deepEqual(status({ control: { paused: true, status: "running" } }), ["blue", "Pausing"]);
  assert.deepEqual(status({ control: { paused: true, status: "paused" } }), ["orange", "Paused"]);
  assert.deepEqual(status({ control: { status: "paused" } }), ["blue", "Starting"]);
  assert.deepEqual(status({ control: { status: "waiting for Buydy connection" } }), [
    "blue",
    "Starting",
  ]);
  assert.deepEqual(status({ heartbeat: { at: Date.now(), lastCycle: null } }), [
    "blue",
    "Running (Live), first cycle in progress",
  ]);
});

test("the monitor answers at once, and marks what is loading, slow or asked again", async () => {
  let at = 0;
  let answer = null;
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const monitor = createHealthMonitor({
    now: () => at,
    checks: {
      broker: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    },
  });
  assert.equal(monitor.read().checking.broker, true);
  await settle();
  answer({ ibkrLoggedIn: true });
  await settle();
  assert.deepEqual(monitor.read(), { ibkrLoggedIn: true, checking: { broker: false } });
  at = 6_000;
  assert.equal(monitor.read().checking.broker, false, "a quick recheck keeps the last answer");
  at = 9_500;
  assert.equal(monitor.read().checking.broker, true, "a slow one shows as loading");
  await settle();
  const old = answer;
  at = 9_600;
  monitor.recheck("broker");
  await settle();
  old({ ibkrLoggedIn: true });
  await settle();
  assert.equal(monitor.read().checking.broker, true, "an answer about the old setting is dropped");
  answer({ ibkrLoggedIn: false });
  await settle();
  assert.deepEqual(monitor.read(), { ibkrLoggedIn: false, checking: { broker: false } });
});
