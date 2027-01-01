// A frozen agent places no new orders: Buydy refuses its token once the free months end, so the
// trader runs no cycle. Paying reopens the same token and the next cycle runs.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { WAITING_FOR_BUYDY_STATUS, createBuydyTokenCheck, readControl } from "@buydy/se-agent";
import { createCustomerBlockedStatus } from "../../src/customerTradingGate.js";
import { createTraderPauseGate } from "../../src/traderPauseGate.js";

/** The stocks API's answer to an ended, unpaid agent token (`attachAgentAccessToken.js`). */
const EXPIRED_BODY = JSON.stringify({
  error: true,
  message:
    "Your 3 free months of Buydy Agent have ended. The agent places no new orders until you pay.",
  code: "agent_token_expired",
  statusCode: 401,
});

/** A Buydy stand-in whose answer the test switches between frozen and paid. */
async function fakeBuydy() {
  const state = { paid: false, calls: 0 };
  const server = http.createServer((req, res) => {
    state.calls += 1;
    if (state.paid) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"items":[]}');
      return;
    }
    res.writeHead(401, { "content-type": "application/json" });
    res.end(EXPIRED_BODY);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { state, server, url: `http://127.0.0.1:${server.address().port}` };
}

test("an expired token keeps the trader from running a cycle until the user pays", async () => {
  const buydy = await fakeBuydy();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-frozen-"));
  const env = { STOCKS_API_URL: buydy.url, STOCKS_AGENT_ACCESS_TOKEN: "bdy_agt_saved" };
  let clock = 0;
  const gate = createTraderPauseGate({
    dir,
    env,
    unloadModel: async () => ({ unloaded: true }),
    blockedStatus: createCustomerBlockedStatus({
      env,
      checkToken: createBuydyTokenCheck({ now: () => clock }),
      reloadToken: () => {},
    }),
  });
  try {
    assert.equal(await gate.beforeTick(), false);
    assert.equal(readControl(dir).status, WAITING_FOR_BUYDY_STATUS);

    buydy.state.paid = true;
    // A cached answer lasts 15 seconds; the next check after that asks Buydy again.
    clock += 16_000;
    assert.equal(await gate.beforeTick(), true);
    assert.equal(readControl(dir).status, "running");
    assert.equal(buydy.state.calls, 2);
  } finally {
    buydy.server.close();
  }
});

test("a missing token waits too, and a Buydy that does not answer does not freeze trading", async () => {
  const blocked = (answer) =>
    createCustomerBlockedStatus({
      env: {},
      checkToken: async () => answer,
      reloadToken: () => {},
    })();
  assert.equal(await blocked("missing"), WAITING_FOR_BUYDY_STATUS);
  assert.equal(await blocked("refused"), WAITING_FOR_BUYDY_STATUS);
  assert.equal(await blocked("expired"), WAITING_FOR_BUYDY_STATUS);
  assert.equal(await blocked("valid"), null);
  assert.equal(await blocked("unknown"), null);
});
