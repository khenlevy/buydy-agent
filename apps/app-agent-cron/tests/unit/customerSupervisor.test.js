import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { agentMenuItems } from "@buydy/se-agent";
import { buildTrayMenu, startTray } from "../../src/trayAdapter.mjs";
import { runSupervisor } from "../../start.mjs";

const MENU_STATE = {
  control: { paused: false, status: "running" },
  profileName: "paper",
  buydyToken: "missing",
  brokerLoggedIn: false,
};

test("tray menu is the agent menu, in order", () => {
  const titles = (platform) =>
    buildTrayMenu(agentMenuItems(MENU_STATE), platform)
      .items.filter((item) => !item.hidden)
      .map((item) => item.title);
  const rest = ["Buydy Agent UI", "Buydy UI", "Pause", "Quit"];
  assert.deepEqual(titles("win32"), ["Buydy Login", "Broker Login", ...rest]);
  assert.deepEqual(titles("darwin"), ["🔴 Buydy Login", "🔴 Broker Login", ...rest]);
});

test("the Buydy item carries the agent status color; a signed-in broker is green; paused shows Start", () => {
  const items = buildTrayMenu(
    agentMenuItems({
      ...MENU_STATE,
      control: { paused: true },
      buydyToken: "valid",
      brokerLoggedIn: true,
    }),
    "win32"
  ).items;
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId["buydy-login"].title, "Buydy Logged In");
  assert.ok(byId["buydy-login"].icon);
  assert.equal(byId["buydy-login"].enabled, false);
  assert.equal(byId["broker-login"].title, "Broker Logged In");
  assert.equal(byId["broker-login"].enabled, false);
  assert.equal(byId["start-pause"].title, "Start");
  assert.equal(byId["buydy-login"].tooltip, "Paused");
  const dot = (state) =>
    agentMenuItems({ ...MENU_STATE, buydyToken: "valid", ...state }).find(
      (item) => item.id === "buydy-login"
    ).dot;
  assert.equal(dot({}), "green");
  assert.equal(dot({ control: { paused: true } }), "orange");
  assert.equal(dot({ updateState: "updating", running: false }), "blue");
  assert.equal(dot({ running: false }), "red");
  assert.equal(dot({ control: { status: "error" } }), "red");
});

test("HEADLESS skips the tray and does not throw", async () => {
  const previous = process.env.HEADLESS;
  process.env.HEADLESS = "true";
  try {
    const tray = await startTray({
      readMenu: async () => agentMenuItems(MENU_STATE),
      onQuit() {},
    });
    assert.equal(tray.started, false);
    assert.equal(tray.reason, "headless");
  } finally {
    if (previous == null) delete process.env.HEADLESS;
    else process.env.HEADLESS = previous;
  }
});

test("a tray init failure does not throw", async () => {
  const previous = process.env.HEADLESS;
  delete process.env.HEADLESS;
  try {
    const tray = await startTray({
      readMenu: async () => agentMenuItems(MENU_STATE),
      onQuit() {},
      loadTray: async () => {
        throw new Error("tray binary missing");
      },
    });
    assert.equal(tray.started, false);
    assert.match(tray.reason, /tray binary missing/);
  } finally {
    if (previous == null) delete process.env.HEADLESS;
    else process.env.HEADLESS = previous;
  }
});

test("supervisor starts the web child before the trader and a tray failure leaves both running", async () => {
  const order = [];
  const children = [];
  process.env.AGENT_DEPLOY_MODE = "customer";
  process.env.AGENT_PROFILE = "live";
  process.env.NODE_ENV = "production";
  process.env.AGENT_BROKER_MODE = "ibkr-live";
  process.env.IBKR_TRADING_MODE = "live";
  process.env.IBKR_ACCOUNT_ID = "U1234567";
  process.env.AGENT_ALLOW_ORDER_PLACEMENT = "true";
  process.env.STOCKS_API_URL = "https://api.example.com";
  process.env.STOCKS_AGENT_SERVICE_TOKEN = "token";
  process.env.BUYDY_AGENT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-supervisor-"));
  process.env.HEADLESS = "true";
  const result = await runSupervisor({
    preflight: async () => {},
    ensureRuntime: async () => {},
    waitForHealth: async () => {
      order.push("health");
    },
    spawnChild: (script) => {
      order.push(script.includes("agentServer") ? "web" : "trader");
      const child = {
        exitCode: null,
        killed: false,
        kill() {
          this.killed = true;
          this.exitCode = 0;
          this.exitListener?.();
        },
        once(event, listener) {
          if (event === "exit") this.exitListener = listener;
        },
      };
      children.push(child);
      return child;
    },
  });
  assert.deepEqual(order, ["web", "health", "trader"]);
  await result.shutdown("test");
  assert.equal(
    children.every((child) => child.killed),
    true
  );
});

test("a refused live gate prints one actionable sentence", async () => {
  const { liveGateSentence } = await import("../../start.mjs");
  assert.match(liveGateSentence(["ibkr_account_is_paper"]), /live account \(it starts with U\)/);
  assert.match(liveGateSentence(["ibkr_account_missing"]), /on the agent page/);
  assert.match(liveGateSentence(["something_new"]), /something_new/);
  assert.match(liveGateSentence([], false), /set up for paper trading/);
});

test("readiness names the first missing step and clears once preflight passes", async () => {
  const { readinessProblem } = await import("../../start.mjs");
  const env = { AGENT_PROFILE: "paper", BUYDY_AGENT_INSTALL: "/nonexistent-buydy-home" };
  const failing = async () => {
    throw new Error("Start MongoDB.");
  };
  assert.equal(await readinessProblem(env, failing), "Start MongoDB.");
  assert.equal(await readinessProblem(env, async () => {}), null);
});

test("a trader that failed starts again only on Start, and only once", async () => {
  const { pauseAgent, readControl, resumeAgent } = await import("@buydy/se-agent");
  process.env.BUYDY_AGENT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-restart-"));
  const traders = [];
  const spawnChild = (script) => {
    const child = {
      exitCode: null,
      listeners: [],
      once: (_event, listener) => child.listeners.push(listener),
      exit(code) {
        child.exitCode = code;
        for (const listener of child.listeners.splice(0)) listener(code, null);
      },
      kill: () => child.exit(0),
    };
    if (!script.includes("agentServer")) traders.push(child);
    return child;
  };
  const wait = () => new Promise((resolve) => setTimeout(resolve, 60));
  const result = await runSupervisor({
    preflight: async () => {},
    waitForHealth: async () => {},
    spawnChild,
    restartPollMs: 5,
  });
  resumeAgent();
  await wait();
  assert.equal(traders.length, 1, "Start on a running trader starts no second one");
  traders[0].exit(1);
  await wait();
  assert.equal(readControl().status, "error");
  pauseAgent();
  await wait();
  assert.equal(traders.length, 1);
  resumeAgent();
  await wait();
  assert.equal(traders.length, 2);
  assert.equal(readControl().paused, false);
  await result.shutdown("test");
  await wait();
  assert.equal(traders.length, 2);
});

test("the menu offers Start after an error and never says Running without Buydy", () => {
  const item = (state, id) =>
    agentMenuItems({ ...MENU_STATE, ...state }).find((row) => row.id === id);
  assert.equal(item({ control: { status: "error" } }, "start-pause").label, "Start");
  const waiting = item({ control: { status: "waiting for Buydy connection" } }, "buydy-login");
  assert.equal(waiting.dot, "red");
  assert.match(waiting.tooltip, /^Not trading: Buydy is not connected/);
});

test("a worker started after a new sign-in gets the saved token, not the launcher's old one", async () => {
  const { workerEnv } = await import("../../launcher.mjs");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "worker-env-"));
  fs.writeFileSync(path.join(home, ".env"), "STOCKS_AGENT_ACCESS_TOKEN=new-sign-in\n");
  const before = process.env.STOCKS_AGENT_ACCESS_TOKEN;
  process.env.STOCKS_AGENT_ACCESS_TOKEN = "old-sign-in";
  try {
    assert.equal(workerEnv(home, "/code").STOCKS_AGENT_ACCESS_TOKEN, "new-sign-in");
  } finally {
    if (before === undefined) delete process.env.STOCKS_AGENT_ACCESS_TOKEN;
    else process.env.STOCKS_AGENT_ACCESS_TOKEN = before;
  }
});
