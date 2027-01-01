import assert from "node:assert/strict";
import test from "node:test";
import { createAccountResultsReporter } from "../../src/reportAccountResults.js";

const performance = (updatedAt) => ({
  updatedAt,
  attemptedAt: updatedAt,
  points: [
    { date: "2027-01-15", nav: 20_000, growth: 1, extra: "dropped" },
    { date: "2027-01-16", nav: 20_100, growth: 1.005 },
  ],
});

function fakeState({ fail } = {}) {
  const calls = [];
  return {
    calls,
    state: () => ({
      async reportAccountDaily(daily) {
        calls.push(daily);
        if (fail) {
          const err = new Error("API 401");
          err.statusCode = 401;
          throw err;
        }
        return { saved: daily.length };
      },
    }),
  };
}

test("sends each new performance series once, with only date, value and growth", async () => {
  const s = fakeState();
  const report = createAccountResultsReporter({ state: s.state });
  assert.deepEqual(await report(performance("t1")), { sent: true, days: 2 });
  assert.deepEqual(await report(performance("t1")), { sent: false, reason: "already_sent" });
  assert.deepEqual(await report(performance("t2")), { sent: true, days: 2 });
  assert.equal(s.calls.length, 2);
  assert.deepEqual(s.calls[0][0], { date: "2027-01-15", nav: 20_000, growth: 1 });
});

test("the owner's agent, with no HTTP state, sends nothing", async () => {
  const report = createAccountResultsReporter({ state: () => null });
  assert.deepEqual(await report(performance("t1")), { sent: false, reason: "no_http_state" });
});

test("nothing to send without a performance series", async () => {
  const s = fakeState();
  const report = createAccountResultsReporter({ state: s.state });
  assert.deepEqual(await report(null), { sent: false, reason: "no_performance" });
  assert.equal(s.calls.length, 0);
});

test("a refused token does not throw and the same series is tried again next time", async () => {
  const s = fakeState({ fail: true });
  const report = createAccountResultsReporter({ state: s.state });
  assert.deepEqual(await report(performance("t1")), { sent: false, reason: "report_failed" });
  await report(performance("t1"));
  assert.equal(s.calls.length, 2);
});
