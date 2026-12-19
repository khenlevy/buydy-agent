import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  classifyIbkrTickle,
  nextSsoTickleDelayMs,
  maintainIbkrBrokerageSession,
  resetIbkrGatewayFetchForTests,
  writePersistedIbkrSafetyState,
} from "../../src/index.js";

function authBody({ authenticated, connected, competing = false }) {
  return {
    ok: true,
    status: 200,
    body: {
      iserver: {
        authStatus: {
          authenticated,
          connected,
          competing,
          message: "",
        },
      },
      ssoExpires: 3_600_000,
    },
  };
}

describe("maintainIbkrBrokerageSession self-heal drills", () => {
  /** @type {string[]} */
  const statePaths = [];

  afterEach(() => {
    resetIbkrGatewayFetchForTests();
    for (const p of statePaths) {
      try {
        fs.unlinkSync(p);
      } catch {
        /* ignore */
      }
    }
    statePaths.length = 0;
  });

  function freshStatePath() {
    const p = path.join(
      os.tmpdir(),
      `ibkr-heal-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
    );
    writePersistedIbkrSafetyState(p, {});
    statePaths.push(p);
    return p;
  }

  it("rebuilds bridge when SSO is alive but brokerage is disconnected", async () => {
    let tickleCount = 0;
    let ssodhCalls = 0;
    const fetchGatewayJson = async (_url, apiPath) => {
      if (apiPath === "/iserver/auth/ssodh/init") {
        ssodhCalls += 1;
        return { ok: true, status: 200, body: {} };
      }
      if (apiPath === "/tickle") {
        tickleCount += 1;
        // Stay brokerage-down through the post-reauth tickle so ssodh must run.
        // Live cookie (not the 3600000 placeholder) so hasActiveSsoSession is true.
        if (tickleCount <= 2) {
          return {
            ok: true,
            status: 200,
            body: {
              iserver: {
                authStatus: {
                  authenticated: false,
                  connected: false,
                  competing: false,
                },
              },
              ssoExpires: 400_000,
            },
          };
        }
        return authBody({ authenticated: true, connected: true });
      }
      return { ok: true, status: 200, body: {} };
    };

    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: "https://127.0.0.1:5055",
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      fetchGatewayJson,
      healDelaysMs: { reauth: 0, ssodh: 0, confirm: 0 },
    });

    assert.equal(ssodhCalls, 1);
    assert.equal(status.readyForBot, true);
    assert.equal(status.reason, "bridge_rebuilt");
    assert.equal(status.recovered, true);
    assert.ok(tickleCount >= 3);
  });

  it("recovers from tickle 401 when SSO cookies are still valid", async () => {
    let tickleCount = 0;
    const fetchGatewayJson = async (_url, apiPath) => {
      if (apiPath === "/tickle") {
        tickleCount += 1;
        if (tickleCount === 1) {
          return {
            ok: true,
            status: 401,
            body: { iserver: { authStatus: {} }, ssoExpires: 120_000 },
          };
        }
        return authBody({ authenticated: true, connected: true });
      }
      return { ok: true, status: 200, body: {} };
    };

    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: "https://127.0.0.1:5055",
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      fetchGatewayJson,
      healDelaysMs: { reauth: 0, ssodh: 0 },
    });

    assert.equal(status.readyForBot, true);
    assert.equal(status.reason, "bridge_rebuilt_after_401");
    assert.equal(status.recovered, true);
  });

  it("declares session lost when SSO cookie is fully gone (cold 401)", async () => {
    const fetchGatewayJson = async (_url, apiPath) => {
      if (apiPath === "/tickle") {
        return {
          ok: true,
          status: 401,
          body: { iserver: { authStatus: {} }, ssoExpires: 0 },
        };
      }
      return { ok: true, status: 401, body: {} };
    };

    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: "https://127.0.0.1:5055",
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      fetchGatewayJson,
      healDelaysMs: { reauth: 0, ssodh: 0, confirm: 0 },
    });

    assert.equal(status.readyForBot, false);
    assert.equal(status.sessionLost, true);
    assert.equal(status.reason, "tickle_401");
    const validity = classifyIbkrTickle(status);
    assert.equal(validity.phase, "sso_dead");
    assert.equal(validity.ordersAllowed, false);
  });

  it("does not reauthenticate a live session while the cookie is counting down", async () => {
    let reauthCalls = 0;
    let validateCalls = 0;
    let tickleCount = 0;
    const fetchGatewayJson = async (_url, apiPath) => {
      if (apiPath === "/iserver/reauthenticate") {
        reauthCalls += 1;
        return { ok: true, status: 200, body: {} };
      }
      if (apiPath === "/sso/validate") {
        validateCalls += 1;
        return { ok: true, status: 200, body: {} };
      }
      if (apiPath === "/tickle") {
        tickleCount += 1;
        return {
          ok: true,
          status: 200,
          body: {
            iserver: {
              authStatus: { authenticated: true, connected: true, competing: false },
            },
            ssoExpires: 45_000,
          },
        };
      }
      return { ok: true, status: 200, body: {} };
    };

    const status = await maintainIbkrBrokerageSession({
      gatewayUrl: "https://127.0.0.1:5055",
      stateFilePath: freshStatePath(),
      skipIfRecentlyActive: false,
      fetchGatewayJson,
      healDelaysMs: { confirm: 0 },
    });

    assert.equal(reauthCalls, 0);
    assert.equal(validateCalls, 0);
    assert.equal(tickleCount, 1);
    assert.equal(status.readyForBot, true);
    assert.equal(status.reason, "ok");
    assert.equal(classifyIbkrTickle(status).renew, false);
    assert.equal(nextSsoTickleDelayMs(45_000, 60_000), 43_500);
    assert.equal(nextSsoTickleDelayMs(8 * 60 * 1000, 60_000), 60_000);
    assert.equal(nextSsoTickleDelayMs(1_200, 60_000), 250);
  });
});
