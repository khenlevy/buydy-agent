import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listenAgentServer } from "../../src/agentServer.js";
import { agentMenuItems } from "@buydy/se-agent";
import { renderControls } from "../../src/trace/controlsView.js";
import { maskedSettings } from "../../src/customerSettings.js";

test("settings responses mask tokens and secrets", () => {
  const masked = maskedSettings({
    STOCKS_API_URL: "https://api.example.com",
    STOCKS_AGENT_SERVICE_TOKEN: "super-secret-token",
    MONGO_URL: "mongodb://127.0.0.1:27017/buydy_agent",
    AGENT_PROFILE: "paper",
  });
  assert.equal(masked.STOCKS_AGENT_SERVICE_TOKEN, "[set]");
  assert.equal(JSON.stringify(masked).includes("super-secret-token"), false);
  assert.equal(masked.STOCKS_API_URL, "https://api.example.com");
  const withPassword = maskedSettings({
    MONGO_URL: "mongodb://agent:secret@127.0.0.1:27017/buydy_agent",
  });
  assert.equal(withPassword.MONGO_URL, "[set]");
  assert.equal(JSON.stringify(withPassword).includes("secret"), false);
});

test("registration handoff saves the token only for Buydy and the start state", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-agent-home-"));
  const state = "b".repeat(32);
  const env = {
    AGENT_PROFILE: "paper",
    BUYDY_AGENT_HOME: home,
    STOCKS_API_URL: "https://api.example.com",
  };
  const server = await listenAgentServer({
    port: 0,
    host: "127.0.0.1",
    env,
    agentConnectState: state,
    readControl: () => ({ paused: false, status: "running" }),
    readHealth: async () => ({
      hostedApi: false,
      mongo: false,
      ollama: false,
      ollamaModel: false,
      ibkrGateway: false,
      ibkrLoggedIn: false,
      ibkrLoginUrl: "https://localhost:5055",
    }),
    logDir: fs.mkdtempSync(path.join(os.tmpdir(), "buydy-customer-ui-")),
  });
  const port = server.address().port;
  try {
    const start = await fetch(`http://127.0.0.1:${port}/api/agent-connect`);
    const startBody = await start.json();
    assert.equal(startBody.needed, true);
    assert.match(startBody.url, /^https:\/\/app\.buydy\.co\/register\?/);
    assert.match(startBody.url, new RegExp(`agentState=${state}`));
    const connect = await fetch(`http://127.0.0.1:${port}/connect`, { redirect: "manual" });
    assert.equal(connect.status, 302);
    assert.equal(connect.headers.get("location"), startBody.url);

    const landing = await fetch(`http://127.0.0.1:${port}/connected`);
    assert.equal(landing.status, 200);
    assert.match(landing.headers.get("content-type"), /text\/html/);
    assert.match(await landing.text(), /\/api\/agent-connect/);

    const refused = await fetch(`http://127.0.0.1:${port}/api/agent-connect`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
      },
      body: JSON.stringify({ state, token: "bdy_agt_abcdefghijklmnopqrstuvwxyz" }),
    });
    assert.equal(refused.status, 403);

    const saved = await fetch(`http://127.0.0.1:${port}/api/agent-connect`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://app.buydy.co",
      },
      body: JSON.stringify({ state, token: "bdy_agt_abcdefghijklmnopqrstuvwxyz" }),
    });
    assert.equal(saved.status, 200);
    assert.equal(env.STOCKS_AGENT_ACCESS_TOKEN, "bdy_agt_abcdefghijklmnopqrstuvwxyz");
    assert.match(fs.readFileSync(path.join(home, ".env"), "utf8"), /STOCKS_AGENT_ACCESS_TOKEN=/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("health answers 200 on loopback and a public bind is refused", async () => {
  const server = await listenAgentServer({
    port: 0,
    host: "127.0.0.1",
    env: {
      AGENT_PROFILE: "paper",
      STOCKS_API_URL: "https://api.example.com",
      MONGO_URL: "mongodb://127.0.0.1:1/buydy_agent",
    },
    readControl: () => ({ paused: false, status: "running" }),
    readHealth: async () => ({ hostedApi: false }),
    healthMonitor: {
      recheck() {},
      read: () => ({
        buydyToken: "missing",
        hostedApi: false,
        mongo: false,
        ollama: false,
        ollamaModel: false,
        ibkrGateway: true,
        ibkrLoggedIn: true,
        ibkrLoginUrl: "https://localhost:5055/sso/Login?forwardTo=22&RL=1&ip2loc=on",
      }),
    },
    logDir: fs.mkdtempSync(path.join(os.tmpdir(), "buydy-customer-ui-")),
  });
  const port = server.address().port;
  try {
    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(health.status, 200);
    const settings = await fetch(`http://127.0.0.1:${port}/api/settings`);
    const body = await settings.json();
    assert.equal(JSON.stringify(body).includes("STOCKS_AGENT_SERVICE_TOKEN"), false);
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(page.status, 200);
    const pageHtml = await page.text();
    assert.match(pageHtml, /data-controls/);
    assert.match(pageHtml, /data-panel="agent"/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/trace`)).status, 200);
    const strip = await (await fetch(`http://127.0.0.1:${port}/controls`)).text();
    assert.match(strip, /Buydy UI/);
    assert.match(strip, /Buydy Login/);
    assert.match(strip, /data-action="pause"/);
    assert.doesNotMatch(strip, /Broker Login</);
    assert.match(strip, /Broker Logged In/);
    assert.doesNotMatch(strip, /Check for Updates|Run once/);
    const menu = await (await fetch(`http://127.0.0.1:${port}/api/menu`)).json();
    assert.deepEqual(
      menu.items.map((item) => item.label),
      ["Buydy Login", "Broker Logged In", "Buydy Agent UI", "Buydy UI", "Pause", "Quit"]
    );
    const login = menu.items.find((item) => item.id === "buydy-login");
    assert.equal(login.href, `http://127.0.0.1:${port}/connect`);
    assert.equal((await fetch(`http://127.0.0.1:${port}/settings`)).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  await assert.rejects(async () => listenAgentServer({ port: 0, host: "0.0.0.0" }), /127\.0\.0\.1/);
});

test("the owner trace server serves the same page without client controls", async () => {
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-owner-ui-"));
  fs.writeFileSync(path.join(logDir, "trace.html"), "<main data-controls hidden></main>");
  const server = await listenAgentServer({
    port: 0,
    controls: false,
    logDir,
    env: { AGENT_PROFILE: "live" },
    buydyConnected: () => true,
  });
  const port = server.address().port;
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/controls`)).status, 404);
    const connect = await fetch(`http://127.0.0.1:${port}/connect`, { redirect: "manual" });
    assert.equal(connect.status, 302);
    assert.equal(connect.headers.get("location"), "https://app.buydy.co");
    const menu = await (await fetch(`http://127.0.0.1:${port}/api/menu`)).json();
    assert.equal(menu.items[0].label, "Buydy Logged In");
    assert.equal(menu.items[0].dot, "green");
    const control = await fetch(`http://127.0.0.1:${port}/api/control`, {
      method: "POST",
      body: JSON.stringify({ action: "pause" }),
    });
    assert.equal(control.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the controls strip marks a finished Buydy login and offers Start when paused", () => {
  const menu = agentMenuItems({
    control: { paused: true },
    profileName: "paper",
    buydyToken: "valid",
    brokerLoggedIn: false,
  }).map((item) => ({ ...item, href: item.enabled ? "https://example.test" : undefined }));
  const strip = renderControls({
    menu,
    health: {
      hostedApi: true,
      buydyToken: "valid",
      mongo: true,
      ollama: true,
      ollamaModel: true,
    },
    paused: true,
    updateStatus: { message: "Running" },
    settings: { STOCKS_AGENT_ACCESS_TOKEN: "[set]" },
  });
  assert.doesNotMatch(strip, />Buydy Login</);
  assert.match(strip, /agent-state wait"><i><\/i>Buydy Logged In/);
  assert.match(strip, /agent-state wait"><i><\/i>Paused/);
  assert.match(strip, /data-action="resume"[^>]*>Start</);
  assert.match(strip, /Broker Login/);
  assert.match(strip, /\[set\]/);
  assert.doesNotMatch(strip, /Buydy Agent UI|>Quit</);
});

test("the IBKR account is saved only when it is a live account", async () => {
  const { saveCustomerIbkrAccount } = await import("../../src/customerSettings.js");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-acct-"));
  const env = { BUYDY_AGENT_INSTALL: home, AGENT_PROFILE: "live" };
  assert.throws(() => saveCustomerIbkrAccount("DU1234567", env), /paper account/);
  assert.throws(() => saveCustomerIbkrAccount("hello", env), /U followed by its digits/);
  saveCustomerIbkrAccount(" u1234567 ", env);
  assert.equal(env.IBKR_ACCOUNT_ID, "U1234567");
});

test("the setup card asks for the account until it is set", async () => {
  const { renderSetup } = await import("../../src/trace/controlsView.js");
  assert.match(renderSetup({ menu: [], settings: {} }), /data-account-form/);
  assert.equal(renderSetup({ menu: [], settings: { IBKR_ACCOUNT_ID: "U1234567" } }), "");
});

test("Buydy Login signs in again when Buydy refuses the saved token", async () => {
  let state = "refused";
  const server = await listenAgentServer({
    port: 0,
    env: { AGENT_PROFILE: "live", STOCKS_AGENT_ACCESS_TOKEN: "bdy_agt_old" },
    checkToken: async () => state,
    logDir: fs.mkdtempSync(path.join(os.tmpdir(), "buydy-refused-")),
  });
  const url = `http://127.0.0.1:${server.address().port}/connect`;
  const target = async () => (await fetch(url, { redirect: "manual" })).headers.get("location");
  try {
    assert.match(await target(), /\/register\?agentReturn=/);
    state = "valid";
    assert.equal(await target(), "https://app.buydy.co");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("once the free months end, the page shows the frozen notice and Buydy Login opens payment", async () => {
  const server = await listenAgentServer({
    port: 0,
    env: { AGENT_PROFILE: "live", STOCKS_AGENT_ACCESS_TOKEN: "bdy_agt_old" },
    checkToken: async () => "expired",
    healthMonitor: { read: () => ({ buydyToken: "expired", checking: {} }), recheck() {} },
    logDir: fs.mkdtempSync(path.join(os.tmpdir(), "buydy-expired-")),
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const access = await (await fetch(`${base}/api/access`)).json();
    assert.deepEqual(access, {
      ended: true,
      state: null,
      payUrl: "https://app.buydy.co/agent-token?from=agent",
    });
    const connect = await fetch(`${base}/connect`, { redirect: "manual" });
    assert.equal(connect.headers.get("location"), "https://app.buydy.co/agent-token?from=agent");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the sign-in window counts down to its close", async () => {
  const { renderAgentConnected } = await import("../../src/agentConnect.js");
  const script = renderAgentConnected().match(/<script>([\s\S]*)<\/script>/)[1];
  const texts = [];
  let closed = false;
  const node = (id) => ({
    set textContent(text) {
      if (id === "text") texts.push(text);
    },
  });
  const run = new Function(
    "location",
    "history",
    "document",
    "window",
    "fetch",
    "setTimeout",
    script
  );
  run(
    { hash: "#state=s&token=t", replace() {} },
    { replaceState() {} },
    { getElementById: node },
    { close: () => (closed = true) },
    async () => ({ ok: true }),
    (fn) => setImmediate(fn)
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(texts.slice(0, 4), [
    "This window closes in 4 seconds.",
    "This window closes in 3 seconds.",
    "This window closes in 2 seconds.",
    "This window closes in 1 second.",
  ]);
  assert.equal(closed, true);
});
