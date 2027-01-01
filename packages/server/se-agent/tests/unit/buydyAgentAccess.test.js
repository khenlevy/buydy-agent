import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createBuydyAgentAccessReader,
  parseBuydyAgentAccess,
} from "../../src/buydyAgentAccess.js";

const ENV = {
  STOCKS_API_URL: "https://api.example.test",
  STOCKS_AGENT_ACCESS_TOKEN: "bdy_a",
};
const ANSWER = {
  access: "ended",
  accessStartedAt: "2027-01-15T12:00:00.000Z",
  accessEndsAt: "2027-04-15T12:00:00.000Z",
  paidThrough: null,
  email: "dropped@example.com",
};

function fakeFetch(status, body) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, auth: init.headers.authorization });
    return { ok: status < 300, status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

test("reads the access dates with the agent's token, and keeps only them", async () => {
  const fetchFn = fakeFetch(200, ANSWER);
  const read = createBuydyAgentAccessReader({ fetchFn });
  assert.deepEqual(await read(ENV), {
    access: "ended",
    accessStartedAt: "2027-01-15T12:00:00.000Z",
    accessEndsAt: "2027-04-15T12:00:00.000Z",
    paidThrough: null,
    monthSoFar: null,
  });
  assert.equal(
    fetchFn.calls[0].url,
    "https://api.example.test/api/v1/agent/v1/state/access",
  );
  assert.equal(fetchFn.calls[0].auth, "Bearer bdy_a");
});

test("reuses an answer for 5 minutes, and never for another token", async () => {
  let clock = 0;
  const fetchFn = fakeFetch(200, ANSWER);
  const read = createBuydyAgentAccessReader({ fetchFn, now: () => clock });
  await read(ENV);
  clock = 4 * 60_000;
  await read(ENV);
  assert.equal(fetchFn.calls.length, 1);
  await read({ ...ENV, STOCKS_AGENT_ACCESS_TOKEN: "bdy_b" });
  assert.equal(fetchFn.calls.length, 2);
  clock = 20 * 60_000;
  await read({ ...ENV, STOCKS_AGENT_ACCESS_TOKEN: "bdy_b" });
  assert.equal(fetchFn.calls.length, 3);
});

test("null without a token, on a refusal, on an unknown state, or without an answer", async () => {
  assert.equal(
    await createBuydyAgentAccessReader({ fetchFn: fakeFetch(200, ANSWER) })({}),
    null,
  );
  assert.equal(
    await createBuydyAgentAccessReader({ fetchFn: fakeFetch(401, {}) })(ENV),
    null,
  );
  assert.equal(parseBuydyAgentAccess({ access: "gold" }), null);
  const broken = async () => {
    throw new Error("offline");
  };
  assert.equal(
    await createBuydyAgentAccessReader({ fetchFn: broken })(ENV),
    null,
  );
});

test("a bad date becomes null, never a guess", () => {
  assert.deepEqual(
    parseBuydyAgentAccess({ access: "active", accessStartedAt: "soon" }),
    {
      access: "active",
      accessStartedAt: null,
      accessEndsAt: null,
      paidThrough: null,
      monthSoFar: null,
    },
  );
});

test("keeps this month's charge for a paying customer and drops a bad plan", () => {
  const month = {
    planId: "fixed",
    feeUsd: 29,
    newProfitUsd: null,
    periodEnd: "2027-06-15T00:00:00Z",
  };
  assert.deepEqual(
    parseBuydyAgentAccess({ access: "paid", monthSoFar: month }).monthSoFar,
    {
      planId: "fixed",
      feeUsd: 29,
      newProfitUsd: null,
      periodEnd: "2027-06-15T00:00:00.000Z",
    },
  );
  assert.equal(
    parseBuydyAgentAccess({ access: "paid", monthSoFar: { planId: "gold" } })
      .monthSoFar,
    null,
  );
});
