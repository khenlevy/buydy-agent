import assert from "node:assert/strict";
import test from "node:test";
import { restoreDataPath } from "../../src/cycle/dataPathCheck.js";

const env = { MONGO_PORT: "27017", STOCKS_API_URL: "http://127.0.0.1:3001" };
const up = { mongoTunnel: { listening: true }, apiTunnel: { listening: true } };

test("a tunnel that answers is left alone", async () => {
  let calls = 0;
  const out = await restoreDataPath(env, {
    portAnswers: async () => true,
    reconnect: async () => (calls += 1),
  });
  assert.deepEqual(out, { down: [], restored: false });
  assert.equal(calls, 0);
});

test("one dead end reopens the tunnel before the cycle reads", async () => {
  const out = await restoreDataPath(env, {
    portAnswers: async (port) => port !== 27017,
    reconnect: async () => up,
  });
  assert.deepEqual(out, { down: [27017], restored: true });
});

test("a reopen that fails does not throw, so the next cycle tries again", async () => {
  const out = await restoreDataPath(env, {
    portAnswers: async () => false,
    reconnect: async () => {
      throw Object.assign(new Error("ssh did not open"), { reason: "ssh_timeout" });
    },
  });
  assert.deepEqual(out, { down: [27017, 3001], restored: false });
});
