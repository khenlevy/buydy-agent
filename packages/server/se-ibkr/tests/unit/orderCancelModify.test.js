import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { createIbkrBrokerAdapter } from "../../src/index.js";

before(() => {
  process.env.IBKR_SELF_HEAL_LOG_DIR = path.join(
    os.tmpdir(),
    "ibkr-heal-cancel-modify",
  );
});

const ACCOUNT = "DU1234567";

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  };
}

function makeAdapter(orderHandler) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const apiPath = url.split("/v1/api")[1];
    const method = init.method || "GET";
    calls.push({
      path: apiPath,
      method,
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    if (apiPath === "/portfolio/accounts")
      return jsonResponse(200, [{ accountId: ACCOUNT }]);
    if (apiPath === "/iserver/accounts")
      return jsonResponse(200, { accounts: [ACCOUNT] });
    if (apiPath.startsWith(`/iserver/account/${ACCOUNT}/order/`))
      return orderHandler(apiPath, method);
    return jsonResponse(200, {});
  };
  const adapter = createIbkrBrokerAdapter({
    env: {},
    accountId: ACCOUNT,
    tradingMode: "paper",
    fetchFn,
    nowFn: () => 1_700_000_000_000,
  });
  return { adapter, calls };
}

describe("IBKR cancelOrder", () => {
  it("DELETEs one order by id and returns the receipt", async () => {
    const { adapter, calls } = makeAdapter(() =>
      jsonResponse(200, { msg: "Request was submitted", order_id: 101 }),
    );
    const out = await adapter.cancelOrder("101", { buydySymbol: "AAA.US" });
    assert.equal(out.orderId, "101");
    assert.equal(out.status, "cancel_submitted");
    const del = calls.filter((c) => c.method === "DELETE");
    assert.deepEqual(
      del.map((c) => c.path),
      [`/iserver/account/${ACCOUNT}/order/101`],
    );
  });

  it("refuses a non-numeric id and never sends cancel-all (-1)", async () => {
    const { adapter, calls } = makeAdapter(() => jsonResponse(200, {}));
    await assert.rejects(adapter.cancelOrder("-1"), {
      code: "IBKR_ORDER_ID_INVALID",
    });
    await assert.rejects(adapter.cancelOrder(""), {
      code: "IBKR_ORDER_ID_INVALID",
    });
    await assert.rejects(adapter.cancelOrder("12; DROP"), {
      code: "IBKR_ORDER_ID_INVALID",
    });
    assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);
  });

  it("throws IBKR_CANCEL_REJECTED with the gateway error text", async () => {
    const { adapter } = makeAdapter(() =>
      jsonResponse(200, { error: "OrderID 101 doesn't exist" }),
    );
    await assert.rejects(adapter.cancelOrder(101), (error) => {
      assert.equal(error.code, "IBKR_CANCEL_REJECTED");
      assert.match(error.message, /doesn't exist/);
      return true;
    });
  });
});

describe("IBKR modifyStopOrder", () => {
  it("POSTs a GTC SELL STP at the new stop", async () => {
    const { adapter, calls } = makeAdapter(() =>
      jsonResponse(200, [{ order_id: "101", order_status: "PreSubmitted" }]),
    );
    const out = await adapter.modifyStopOrder({
      orderId: "101",
      conid: 265598,
      quantity: 4,
      stopPrice: 102.5,
      buydySymbol: "AAPL.US",
    });
    assert.equal(out.status, "modify_submitted");
    assert.equal(out.stopPrice, 102.5);
    const post = calls.find(
      (c) => c.method === "POST" && c.path.endsWith("/order/101"),
    );
    assert.deepEqual(post.body, {
      acctId: ACCOUNT,
      conid: 265598,
      orderType: "STP",
      side: "SELL",
      quantity: 4,
      auxPrice: 102.5,
      price: 102.5,
      tif: "GTC",
      outsideRTH: false,
    });
  });

  it("refuses a modify without conid, quantity, or stop", async () => {
    const { adapter, calls } = makeAdapter(() => jsonResponse(200, {}));
    await assert.rejects(
      adapter.modifyStopOrder({
        orderId: "1",
        conid: 0,
        quantity: 1,
        stopPrice: 1,
      }),
      { code: "IBKR_MODIFY_INVALID" },
    );
    await assert.rejects(
      adapter.modifyStopOrder({
        orderId: "1",
        conid: 5,
        quantity: 0,
        stopPrice: 1,
      }),
      { code: "IBKR_MODIFY_INVALID" },
    );
    await assert.rejects(
      adapter.modifyStopOrder({
        orderId: "1",
        conid: 5,
        quantity: 1,
        stopPrice: -1,
      }),
      { code: "IBKR_MODIFY_INVALID" },
    );
    assert.equal(calls.filter((c) => c.method === "POST").length, 0);
  });
});

describe("IBKR listOpenOrders while the order book loads", () => {
  function ordersAdapter(responses) {
    let n = 0;
    const fetchFn = async (url) => {
      const apiPath = url.split("/v1/api")[1];
      if (apiPath === "/iserver/account/orders") {
        const body = responses[Math.min(n, responses.length - 1)];
        n += 1;
        return jsonResponse(200, body);
      }
      if (apiPath === "/portfolio/accounts")
        return jsonResponse(200, [{ accountId: ACCOUNT }]);
      if (apiPath === "/iserver/accounts")
        return jsonResponse(200, { accounts: [ACCOUNT] });
      return jsonResponse(200, {});
    };
    const adapter = createIbkrBrokerAdapter({
      env: {},
      accountId: ACCOUNT,
      tradingMode: "paper",
      fetchFn,
      nowFn: () => 1_700_000_000_000,
    });
    return { adapter, count: () => n };
  }
  const WORKING = {
    conid: 5,
    orderId: 11,
    ticker: "MSFT",
    currency: "USD",
    side: "SELL",
    remainingQuantity: 4,
    price: 300,
    status: "Submitted",
  };

  it("asks again when the first answer is an empty non-snapshot list", async () => {
    const { adapter, count } = ordersAdapter([
      { orders: [], snapshot: false },
      { orders: [WORKING], snapshot: true },
    ]);
    const rows = await adapter.listOpenOrders();
    assert.equal(rows.length, 1);
    assert.equal(count(), 2);
  });

  it("throws unreadable when the book is still loading on the second read", async () => {
    const { adapter } = ordersAdapter([{ orders: [], snapshot: false }]);
    await assert.rejects(adapter.listOpenOrders(), {
      code: "IBKR_OPEN_ORDERS_UNREADABLE",
    });
  });

  it("accepts a settled empty book", async () => {
    const { adapter, count } = ordersAdapter([{ orders: [], snapshot: true }]);
    assert.deepEqual(await adapter.listOpenOrders(), []);
    assert.equal(count(), 1);
  });
});
