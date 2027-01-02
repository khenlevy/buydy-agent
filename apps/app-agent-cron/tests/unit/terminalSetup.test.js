import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  clearTerminalSetup,
  markTerminalSetup,
  terminalSetupActive,
} from "../../src/install/setupMarker.js";
import { canAskInTerminal, runTerminalSetup } from "../../src/install/terminalSetup.js";

const LOGIN_URL = "https://localhost:5055/sso/Login?forwardTo=22&RL=1&ip2loc=on";

/** A fake agent: Buydy and IBKR sign in as soon as their page is opened, unless told not to. */
function fakeAgent({ answers = [], signIn = true, account = "", paused = false } = {}) {
  const state = { buydy: false, ibkr: false, account, paused, opened: [], said: [], clock: 0 };
  const deps = {
    say: (text) => state.said.push(text),
    ask: async (question) => {
      state.said.push(question);
      return answers.shift() ?? "";
    },
    open: (url) => {
      state.opened.push(url);
      if (!signIn) return;
      if (url.endsWith("/connect")) state.buydy = true;
      else state.ibkr = true;
    },
    sleep: async (ms) => {
      state.clock += ms;
    },
    now: () => state.clock,
    get: async (route) => {
      if (route === "/api/agent-connect") return { needed: !state.buydy };
      if (route === "/api/settings") return { settings: { IBKR_ACCOUNT_ID: state.account } };
      if (route === "/api/control") return { paused: state.paused };
      return { ibkrGateway: true, ibkrLoggedIn: state.ibkr, ibkrLoginUrl: LOGIN_URL };
    },
    post: async (route, body) => {
      if (route === "/api/control") {
        assert.equal(body.action, "resume");
        state.paused = false;
        return { ok: true, body: {} };
      }
      assert.equal(route, "/api/settings/ibkr-account");
      if (!/^U\d+$/.test(body.account)) return { ok: false, body: { error: "paper account" } };
      state.account = body.account;
      return { ok: true, body: { saved: true } };
    },
  };
  return { state, deps };
}

test("setup opens Buydy, asks again after a refused account, then opens IBKR", async () => {
  const { state, deps } = fakeAgent({ answers: ["DU123", "U1234567", ""] });
  const result = await runTerminalSetup({ port: 3928, deps });
  assert.deepEqual(result, { buydy: true, account: true, ibkr: true, running: true });
  assert.deepEqual(state.opened, ["http://127.0.0.1:3928/connect", LOGIN_URL]);
  assert.equal(state.account, "U1234567");
  const said = state.said.join("\n");
  assert.match(said, /paper account/);
  assert.match(said, /https:\/\/localhost:5055\./);
  assert.ok(said.indexOf("real orders") < said.indexOf("Press Return to open it"));
  assert.match(said, /All done/);
});

test("a skipped account never opens the IBKR sign-in", async () => {
  const { state, deps } = fakeAgent({ answers: [""] });
  const result = await runTerminalSetup({ port: 3928, deps });
  assert.deepEqual(result, { buydy: true, account: false, ibkr: false, running: false });
  assert.equal(state.opened.length, 1);
  assert.match(state.said.join("\n"), /only after all three steps/);
});

test("a second install reuses the account, and an unfinished sign-in ends by itself", async () => {
  const { deps } = fakeAgent({ signIn: false, account: "U7654321" });
  const result = await runTerminalSetup({ port: 3928, deps });
  assert.deepEqual(result, { buydy: false, account: true, ibkr: false, running: false });
});

test("a paused agent is never called running: Return starts it, n keeps it paused", async () => {
  const start = fakeAgent({ account: "U1234567", paused: true, answers: ["", ""] });
  start.state.buydy = true;
  start.state.ibkr = true;
  const started = await runTerminalSetup({ port: 3928, deps: start.deps });
  assert.equal(started.running, true);
  assert.equal(start.state.paused, false);
  assert.match(start.state.said.join("\n"), /All done\. Buydy Agent is running/);

  const keep = fakeAgent({ account: "U1234567", paused: true, answers: ["n"] });
  keep.state.buydy = true;
  keep.state.ibkr = true;
  const kept = await runTerminalSetup({ port: 3928, deps: keep.deps });
  assert.equal(kept.running, false);
  assert.equal(keep.state.paused, true);
  const said = keep.state.said.join("\n");
  assert.doesNotMatch(said, /is running/);
  assert.match(said, /installed and paused/);
});

test("a question cut short (Ctrl-C) over a paused agent never says running", async () => {
  const { state, deps } = fakeAgent({ account: "U1234567", paused: true });
  state.buydy = true;
  state.ibkr = true;
  deps.ask = async () => {
    throw new Error("Aborted with Ctrl+C");
  };
  const result = await runTerminalSetup({ port: 3928, deps });
  assert.equal(result.running, false);
  assert.doesNotMatch(state.said.join("\n"), /is running/);
});

test("questions need a terminal on both ends", () => {
  assert.equal(canAskInTerminal({ isTTY: true }, { isTTY: true }), true);
  assert.equal(canAskInTerminal({}, { isTTY: true }), false);
});

test("the marker keeps the launcher's page closed, and an old one does not count", () => {
  const env = { BUYDY_AGENT_INSTALL: fs.mkdtempSync(path.join(os.tmpdir(), "buydy-mark-")) };
  assert.equal(terminalSetupActive(env), false);
  markTerminalSetup(env);
  assert.equal(terminalSetupActive(env), true);
  assert.equal(terminalSetupActive(env, Date.now() + 3_600_000), false);
  clearTerminalSetup(env);
  assert.equal(terminalSetupActive(env), false);
});
