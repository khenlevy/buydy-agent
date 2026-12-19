import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildIbkrGatewayLoginUrl,
  buildLockedIbkrGatewayConfYaml,
  ibkrGatewayCorsOriginPattern,
  maintainIbkrBrokerageSession,
  readPersistedIbkrSafetyState,
  resetIbkrGatewayFetchForTests,
  setIbkrGatewayFetchForTests,
  shouldOpenFreshGatewayTab,
  trustIbkrGatewayCertOnMac,
  writePersistedIbkrSafetyState,
} from "../../src/index.js";
import { decideGatewayTabOpen } from "../../src/gatewayManager.js";

before(() => {
  process.env.IBKR_SELF_HEAL_LOG_DIR = path.join(os.tmpdir(), "ibkr-heal-gateway-char");
});

const statePaths = [];
afterEach(() => {
  resetIbkrGatewayFetchForTests();
  for (const p of statePaths) fs.rmSync(p, { force: true });
  statePaths.length = 0;
});

function freshStatePath(initial = {}) {
  const p = path.join(os.tmpdir(), `ibkr-gw-char-${process.pid}-${Math.random()}.json`);
  writePersistedIbkrSafetyState(p, initial);
  statePaths.push(p);
  return p;
}

function tickleReply(status, { authenticated, connected, competing = false, ssoExpires } = {}) {
  return {
    ok: status === 200,
    status,
    body: {
      iserver: {
        authStatus: { authenticated, connected, competing, message: "m" },
      },
      ...(ssoExpires !== undefined ? { ssoExpires } : {}),
    },
  };
}

const URL = "https://127.0.0.1:5055";
const noDelays = { reauth: 0, ssodh: 0, confirm: 0 };

describe("gateway pure helpers", () => {
  it("builds the CORS pattern, login URL and locked conf", () => {
    assert.equal(ibkrGatewayCorsOriginPattern(), "https://(localhost|127[.]0[.]0[.]1):5055");
    assert.equal(ibkrGatewayCorsOriginPattern("x"), "https://(localhost|127[.]0[.]0[.]1):5055");
    assert.equal(
      buildIbkrGatewayLoginUrl("https://127.0.0.1:5055/"),
      "https://localhost:5055/sso/Login?forwardTo=22&RL=1&ip2loc=on"
    );
    const yaml = buildLockedIbkrGatewayConfYaml({
      listenPort: 6000,
      listenSsl: false,
    });
    assert.match(yaml, /^listenPort: 6000$/m);
    assert.match(yaml, /^listenSsl: false$/m);
    assert.match(yaml, /origin\.allowed: "https:\/\/\(localhost\|127\[\.\]0\[\.\]0\[\.\]1\):6000"/);
    assert.ok(yaml.endsWith("    - 127.0.0.1\n    - 0:0:0:0:0:0:0:1\n  deny: []\n"));
  });

  it("decides fresh tabs", () => {
    assert.equal(shouldOpenFreshGatewayTab({ freshTab: true }), true);
    assert.equal(shouldOpenFreshGatewayTab({ tickleStatus: 403 }), true);
    assert.equal(shouldOpenFreshGatewayTab({ reason: "Logged out" }), true);
    assert.equal(shouldOpenFreshGatewayTab({ trigger: "sso_dead" }), true);
    assert.equal(shouldOpenFreshGatewayTab({ trigger: "competing" }), false);
    assert.equal(shouldOpenFreshGatewayTab(), false);
  });

  it("labels tab decisions", () => {
    const label = (input) => decideGatewayTabOpen(input).intendedReason;
    assert.equal(label({ trigger: "yarn_ibkr_login" }), "explicit_relogin");
    assert.equal(label({ reason: "SSO_EXPIRING" }), "session_expiry");
    assert.equal(label({ tickleStatus: 401 }), "tickle_failure");
    assert.equal(label({ trigger: "sso_requires_browser" }), "tickle_failure");
    assert.equal(label({ trigger: "rate_limited_penalty_box" }), "safety_guard");
    assert.equal(label({}), "unspecified");
    const full = decideGatewayTabOpen({
      trigger: " Competing ",
      tickleStatus: "x",
    });
    assert.equal(full.trigger, "competing");
    assert.equal(full.tickleStatus, null);
  });

  it("refuses cert trust off macOS", { skip: process.platform === "darwin" }, () => {
    assert.deepEqual(trustIbkrGatewayCertOnMac({ installDir: "/nope" }), {
      ok: false,
      reason: "macos_only",
      hint: "Trust https://localhost:5055 manually in your browser.",
    });
  });
});

describe("maintainIbkrBrokerageSession branches", () => {
  it("returns the penalty box result without a network call", async () => {
    let calls = 0;
    const until = new Date(Date.now() + 60_000).toISOString();
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: freshStatePath({ penaltyUntil: until }),
      fetchGatewayJson: async () => {
        calls += 1;
        return tickleReply(200, {});
      },
    });
    assert.equal(calls, 0);
    assert.deepEqual(status, {
      running: true,
      gatewayUrl: URL,
      loginUrl: buildIbkrGatewayLoginUrl(URL),
      tickleStatus: 429,
      authenticated: false,
      connected: false,
      competing: false,
      rateLimited: true,
      penaltyUntil: until,
      apiProbe: { tickleStatus: 429, authMessage: "rate_limited_penalty_box" },
      readyForBot: false,
      recovered: false,
      sessionLost: false,
      reason: "rate_limited_penalty_box",
    });
  });

  it("skips the keepalive when iserver activity and the maintain probe are fresh", async () => {
    const now = new Date().toISOString();
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: freshStatePath({
        lastIserverActivityAt: now,
        lastMaintainReadyAt: now,
      }),
      fetchGatewayJson: async () => {
        throw new Error("should not be called");
      },
    });
    assert.equal(status.skippedKeepalive, true);
    assert.equal(status.readyForBot, true);
    assert.equal(status.reason, "ok");
  });

  it("opens the penalty box on a tickle 429", async () => {
    const file = freshStatePath();
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: file,
      skipIfRecentlyActive: false,
      fetchGatewayJson: async () => ({ ok: false, status: 429, body: null }),
    });
    assert.equal(status.reason, "rate_limited_penalty_box");
    assert.equal(status.rateLimited, true);
    assert.equal(readPersistedIbkrSafetyState(file).penaltyUntil, status.penaltyUntil);
    assert.equal(readPersistedIbkrSafetyState(file).lastRateLimitPath, "/tickle");
  });

  it("reports unreachable, rejected and competing", async () => {
    const run = (reply) =>
      maintainIbkrBrokerageSession({
        gatewayUrl: URL,
        stateFilePath: freshStatePath(),
        skipIfRecentlyActive: false,
        fetchGatewayJson: async () => reply,
        healDelaysMs: noDelays,
      });
    const unreachable = await run(null);
    assert.equal(unreachable.reason, "tickle_unreachable");
    assert.equal(unreachable.tickleStatus, null);
    assert.equal((await run({ ok: false, status: 500, body: {} })).reason, "tickle_rejected");
    const competing = await run(tickleReply(200, { competing: true }));
    assert.equal(competing.reason, "competing");
    assert.equal(competing.readyForBot, false);
  });

  it("uses the global test override when no fetch is passed", async () => {
    setIbkrGatewayFetchForTests(async () =>
      tickleReply(200, {
        authenticated: true,
        connected: true,
        ssoExpires: 500_000,
      })
    );
    const file = freshStatePath();
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: file,
      skipIfRecentlyActive: false,
    });
    assert.equal(status.reason, "ok");
    assert.equal(status.readyForBot, true);
    assert.equal(status.sessionValidity.phase, "ready");
    assert.equal(status.apiProbe.authMessage, "m");
    const disk = readPersistedIbkrSafetyState(file);
    assert.equal(typeof disk.sessionHealthyAt, "string");
    assert.equal(disk.sessionHealthyAt, disk.lastMaintainReadyAt);
  });

  it("clears the ssodh cooldown on a cold 401", async () => {
    const file = freshStatePath({
      ssodhCooldownUntil: new Date(Date.now() + 1e6).toISOString(),
    });
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: file,
      skipIfRecentlyActive: false,
      fetchGatewayJson: async () => tickleReply(401, { ssoExpires: 3_600_000 }),
    });
    assert.equal(status.reason, "tickle_401");
    assert.equal(status.sessionLost, true);
    assert.equal(readPersistedIbkrSafetyState(file).ssodhCooldownUntil, null);
  });

  it("does not try the bridge on a soft 401 when attemptBridgeOn401 is false", async () => {
    const paths = [];
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      attemptBridgeOn401: false,
      fetchGatewayJson: async (_u, p) => {
        paths.push(p);
        return tickleReply(401, { ssoExpires: 100_000 });
      },
    });
    assert.deepEqual(paths, ["/tickle"]);
    assert.equal(status.reason, "tickle_401");
  });

  it("soft 401 whose bridge rebuild stays lost writes a 3-minute ssodh cooldown", async () => {
    const file = freshStatePath();
    const paths = [];
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: file,
      skipIfRecentlyActive: false,
      healDelaysMs: noDelays,
      fetchGatewayJson: async (_u, p) => {
        paths.push(p);
        return tickleReply(401, { ssoExpires: 100_000 });
      },
    });
    assert.deepEqual(paths, ["/tickle", "/sso/validate", "/iserver/reauthenticate", "/tickle"]);
    assert.equal(status.reason, "tickle_401");
    assert.equal(status.sessionLost, true);
    const until = Date.parse(readPersistedIbkrSafetyState(file).ssodhCooldownUntil);
    assert.ok(until - Date.now() > 170_000 && until - Date.now() <= 180_000);
  });

  it("brokerage-down with a placeholder cookie skips ssodh and reports bridge_down", async () => {
    const paths = [];
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      healDelaysMs: noDelays,
      fetchGatewayJson: async (_u, p) => {
        paths.push(p);
        if (p === "/tickle") {
          return tickleReply(200, {
            authenticated: false,
            connected: false,
            ssoExpires: 3_600_000,
          });
        }
        return { ok: true, status: 200, body: {} };
      },
    });
    assert.deepEqual(paths, [
      "/tickle",
      "/sso/validate",
      "/iserver/reauthenticate",
      "/tickle",
      "/iserver/auth/ssodh/init",
      "/tickle",
    ]);
    assert.equal(status.reason, "bridge_down");
    assert.equal(status.readyForBot, false);
    assert.equal(status.recovered, false);
  });

  it("swallows rejected sso/validate, reauthenticate and ssodh calls", async () => {
    let tickles = 0;
    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: URL,
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      healDelaysMs: noDelays,
      fetchGatewayJson: async (_u, p) => {
        if (p === "/tickle") {
          tickles += 1;
          return tickles >= 3
            ? tickleReply(200, {
                authenticated: true,
                connected: true,
                ssoExpires: 400_000,
              })
            : tickleReply(200, {
                authenticated: false,
                connected: false,
                ssoExpires: 400_000,
              });
        }
        throw new Error(`boom ${p}`);
      },
    });
    assert.equal(status.reason, "bridge_rebuilt");
    assert.equal(status.readyForBot, true);
  });

  it("shares one in-flight maintain across concurrent callers", async () => {
    let tickles = 0;
    const opts = {
      gatewayUrl: URL,
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      fetchGatewayJson: async () => {
        tickles += 1;
        return tickleReply(200, {
          authenticated: true,
          connected: true,
          ssoExpires: 500_000,
        });
      },
    };
    const [a, b] = await Promise.all([
      maintainIbkrBrokerageSession(opts),
      maintainIbkrBrokerageSession(opts),
    ]);
    assert.equal(a, b);
    assert.equal(tickles, 1);
  });
});
