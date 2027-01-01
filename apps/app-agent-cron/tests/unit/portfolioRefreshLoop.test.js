import assert from "node:assert/strict";
import test from "node:test";
import { refreshPortfolioOnce, startPortfolioRefreshLoop } from "../../src/portfolioRefreshLoop.js";

function deps({ token = "", ready = true, refresh } = {}) {
  const seen = {};
  return {
    seen,
    env: { STOCKS_AGENT_ACCESS_TOKEN: token },
    createDataProvider: () => ({ getCompanyDeepDive: async () => ({ companies: [] }) }),
    createBroker: (_opts, _env, provider) => {
      seen.brokerProvider = provider;
      return { broker: { kind: "ibkr-live" }, brokerKind: "ibkr-live" };
    },
    openSession: async () => ({ ready, reason: ready ? "ok" : "ibkr_session_not_ready" }),
    refresh:
      refresh ||
      (async (input) => {
        seen.refreshed = input;
        return { performance: { points: [], updatedAt: "t1" } };
      }),
    reportResults: async (performance) => {
      seen.reported = performance;
    },
  };
}

test("without Buydy Login the IBKR figures still refresh; dividends wait for the token", async () => {
  const d = deps();
  assert.deepEqual(await refreshPortfolioOnce(d), { ok: true });
  assert.equal(d.seen.refreshed.dataProvider, undefined);
  assert.equal(d.seen.brokerProvider, null);
});

test("with a token, dividends are read too and the daily series goes to Buydy", async () => {
  const d = deps({ token: "t" });
  await refreshPortfolioOnce(d);
  assert.equal(typeof d.seen.refreshed.dataProvider.getCompanyDeepDive, "function");
  assert.deepEqual(d.seen.reported, { points: [], updatedAt: "t1" });
});

test("without a token nothing is sent to Buydy", async () => {
  const d = deps();
  await refreshPortfolioOnce(d);
  assert.equal(d.seen.reported, undefined);
});

test("a broker that is not signed in writes nothing", async () => {
  const d = deps({ ready: false });
  assert.deepEqual(await refreshPortfolioOnce(d), { ok: false, reason: "ibkr_session_not_ready" });
  assert.equal(d.seen.refreshed, undefined);
});

test("a tick still running is not doubled, and a failure does not stop the loop", async () => {
  let calls = 0;
  let release;
  const d = deps({
    refresh: () => {
      calls += 1;
      if (calls === 1) return new Promise((resolve) => (release = resolve));
      throw new Error("gateway down");
    },
  });
  const loop = startPortfolioRefreshLoop({ ...d, firstTickMs: 60_000 });
  const first = loop.tick();
  await new Promise((resolve) => setImmediate(resolve));
  await loop.tick();
  assert.equal(calls, 1);
  release();
  await first;
  await loop.tick();
  assert.equal(calls, 2);
  loop.stop();
});
