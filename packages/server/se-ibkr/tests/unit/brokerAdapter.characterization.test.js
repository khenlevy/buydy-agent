import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import {
  buildIbkrOrderPayload,
  createIbkrBrokerAdapter,
} from "../../src/index.js";

before(() => {
  process.env.IBKR_SELF_HEAL_LOG_DIR = path.join(
    os.tmpdir(),
    "ibkr-heal-adapter-char",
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

/**
 * Route-table fetch mock. `routes` is a list of [matcher, handler] where the matcher
 * is a predicate on the path after `/v1/api`.
 */
function createMockGateway(routes) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const apiPath = url.split("/v1/api")[1];
    calls.push({
      path: apiPath,
      method: init.method || "GET",
      body: init.body,
      headers: init.headers,
    });
    for (const [match, handler] of routes) {
      if (match(apiPath, init)) return handler(apiPath, init);
    }
    return jsonResponse(200, {});
  };
  return { fetchFn, calls };
}

const is = (p) => (apiPath) => apiPath === p;
const starts = (p) => (apiPath) => apiPath.startsWith(p);
const ends = (p) => (apiPath) => apiPath.endsWith(p);

function baseRoutes(extra = []) {
  return [
    ...extra,
    [
      is("/portfolio/accounts"),
      () => jsonResponse(200, [{ accountId: ACCOUNT }]),
    ],
    [is("/iserver/accounts"), () => jsonResponse(200, { accounts: [ACCOUNT] })],
  ];
}

function makeAdapter(routes, opts = {}) {
  const gw = createMockGateway(routes);
  let now = opts.startNow ?? 1_700_000_000_000;
  const adapter = createIbkrBrokerAdapter({
    env: {},
    accountId: ACCOUNT,
    tradingMode: "paper",
    fetchFn: gw.fetchFn,
    nowFn: () => now,
    ...opts.adapterOptions,
  });
  return {
    adapter,
    calls: gw.calls,
    advance(ms) {
      now += ms;
    },
  };
}

describe("buildIbkrOrderPayload characterization", () => {
  it("builds a parent-only order when no stop/target is given and defaults tif to DAY", () => {
    const payload = buildIbkrOrderPayload({
      accountId: ACCOUNT,
      conid: "265598",
      order: {
        side: "sell",
        quantity: 3,
        price: 12.5,
        clientOrderId: "abc def",
      },
    });
    assert.deepEqual(payload, {
      orders: [
        {
          acctId: ACCOUNT,
          conid: 265598,
          cOID: "abc_def",
          orderType: "LMT",
          side: "SELL",
          quantity: 3,
          price: 12.5,
          tif: "DAY",
          outsideRTH: false,
        },
      ],
    });
  });

  it("attaches STP and LMT children with exit side and GTC tif", () => {
    const payload = buildIbkrOrderPayload({
      accountId: ACCOUNT,
      conid: 1,
      order: {
        side: "SELL",
        quantity: 2,
        limitPrice: 10,
        stopLossPrice: 11,
        takeProfitPrice: 8,
        tif: "gtc",
        clientOrderId: "x",
      },
    });
    assert.deepEqual(payload.orders.slice(1), [
      {
        acctId: ACCOUNT,
        conid: 1,
        parentId: "x",
        orderType: "STP",
        side: "BUY",
        quantity: 2,
        auxPrice: 11,
        tif: "GTC",
        outsideRTH: false,
      },
      {
        acctId: ACCOUNT,
        conid: 1,
        parentId: "x",
        orderType: "LMT",
        side: "BUY",
        quantity: 2,
        price: 8,
        tif: "GTC",
        outsideRTH: false,
      },
    ]);
    assert.equal(payload.orders[0].tif, "GTC");
  });

  it("throws the fractional error with code and status", () => {
    assert.throws(
      () =>
        buildIbkrOrderPayload({
          accountId: ACCOUNT,
          conid: 1,
          order: { quantity: 0 },
        }),
      (err) =>
        err.code === "IBKR_FRACTIONAL_QUANTITY_BLOCKED" &&
        err.statusCode === 400 &&
        err.message ===
          "IBKR Client Portal Gateway requires whole-share integer quantity >= 1 (received 0).",
    );
  });
});

describe("createIbkrBrokerAdapter characterization", () => {
  it("exposes kind, ownerUserId default, accountId and tradingMode", () => {
    const { adapter } = makeAdapter(baseRoutes());
    assert.equal(adapter.kind, "ibkr-paper");
    assert.equal(adapter.ownerUserId, "local-owner");
    assert.equal(adapter.accountId, ACCOUNT);
    assert.equal(adapter.tradingMode, "paper");
  });

  it("sends JSON headers and the loopback user agent", async () => {
    const { adapter, calls } = makeAdapter(
      baseRoutes([[ends("/summary"), () => jsonResponse(200, {})]]),
    );
    await adapter.getAccountSummary();
    assert.deepEqual(calls[0].headers, {
      accept: "application/json",
      "content-type": "application/json",
      "user-agent": "Buydy-Local-Agent/1.0",
    });
  });

  it("shapes and caches the account summary for 3s", async () => {
    const summary = {
      totalcashvalue: { amount: 1000, currency: "EUR" },
      netliquidation: { amount: 5000 },
      buyingpower: { amount: 2000 },
    };
    const { adapter, calls, advance } = makeAdapter(
      baseRoutes([[ends("/summary"), () => jsonResponse(200, summary)]]),
    );
    const first = await adapter.getAccountSummary();
    assert.deepEqual(first, {
      kind: "ibkr-paper",
      accountId: ACCOUNT,
      liveBroker: false,
      currency: "EUR",
      cash: 1000,
      netLiquidationUsd: 5000,
      buyingPower: 2000,
      rawSummary: summary,
    });
    await adapter.getAccountSummary();
    assert.equal(calls.filter((c) => c.path.endsWith("/summary")).length, 1);
    advance(3_000);
    await adapter.getAccountSummary();
    assert.equal(calls.filter((c) => c.path.endsWith("/summary")).length, 2);
    // /portfolio/accounts is primed once only.
    assert.equal(
      calls.filter((c) => c.path === "/portfolio/accounts").length,
      1,
    );
  });

  it("maps USD and non-USD positions", async () => {
    const rows = [
      {
        conid: 1,
        ticker: "AAPL",
        currency: "USD",
        position: 10,
        avgPrice: 100,
        mktPrice: 110,
        mktValue: 1100,
        unrealizedPnl: 100,
      },
      {
        conid: 2,
        ticker: "BHP",
        listingExchange: "ASX",
        currency: "AUD",
        position: 100,
        avgPrice: 40,
        baseAvgPrice: 26,
        mktPrice: 50,
        baseMktPrice: 32.5,
        mktValue: 5000,
        baseMktValue: 3250,
        unrealizedPnl: 1000,
        baseUnrealizedPnl: 650,
      },
    ];
    const { adapter } = makeAdapter(
      baseRoutes([[ends("/positions/0"), () => jsonResponse(200, rows)]]),
    );
    const mapped = await adapter.getPositions();
    assert.deepEqual(mapped[0], {
      conid: 1,
      buydySymbol: mapped[0].buydySymbol,
      symbol: mapped[0].buydySymbol,
      quantity: 10,
      avgPrice: 100,
      marketPrice: 110,
      nativeAvgPrice: 100,
      nativeMarketPrice: 110,
      nativeMarketValue: 1100,
      marketValue: 1100,
      marketValueUsd: 1100,
      fxToUsd: 1,
      unrealizedPnl: 100,
      realizedPnl: null,
      currency: "USD",
      mappedBy: "ticker",
    });
    const aud = mapped[1];
    assert.equal(aud.currency, "AUD");
    assert.equal(aud.fxToUsd, 0.65);
    assert.equal(aud.marketValueUsd, 3250);
    assert.equal(aud.avgPrice, 26);
    assert.equal(aud.marketPrice, 32.5);
    assert.equal(aud.unrealizedPnl, 650);
    assert.equal(aud.nativeMarketValue, 5000);
  });

  it("returns [] for non-array positions payloads and marks pinned conids", async () => {
    const { adapter } = makeAdapter(
      baseRoutes([
        [
          ends("/positions/0"),
          () =>
            jsonResponse(200, [
              { conid: 77, ticker: "ZZZ", currency: "USD", position: 1 },
            ]),
        ],
      ]),
    );
    adapter.rememberInstrument(77, "zzz.us");
    const mapped = await adapter.getPositions();
    assert.equal(mapped[0].buydySymbol, "ZZZ.US");
    assert.equal(mapped[0].mappedBy, "conid");

    const empty = makeAdapter(
      baseRoutes([[ends("/positions/0"), () => jsonResponse(200, {})]]),
    );
    assert.deepEqual(await empty.adapter.getPositions(), []);
  });

  it("filters terminal open orders and maps fields; throws on a failed read", async () => {
    const rows = [
      {
        conid: 5,
        orderId: 11,
        ticker: "MSFT",
        currency: "USD",
        side: "BUY",
        remainingQuantity: 4,
        price: 300,
        status: "Submitted",
        lastExecutionTime: "t",
      },
      { conid: 6, status: "Filled" },
      { conid: 7, status: " Cancelled " },
    ];
    const { adapter } = makeAdapter(
      baseRoutes([
        [
          is("/iserver/account/orders"),
          () => jsonResponse(200, { orders: rows }),
        ],
      ]),
    );
    const mapped = await adapter.listOpenOrders();
    assert.equal(mapped.length, 1);
    assert.deepEqual(mapped[0], {
      conid: 5,
      ibkrOrderId: 11,
      buydySymbol: mapped[0].buydySymbol,
      symbol: mapped[0].buydySymbol,
      side: "BUY",
      quantity: 4,
      limitPrice: 300,
      usdLimitPrice: 300,
      currency: "USD",
      status: "Submitted",
      placedAt: "t",
      orderType: null,
      timeInForce: null,
      auxPrice: null,
      parentId: null,
      orderRef: null,
    });

    // An unknown order book must never read as "no working orders" (an exit could run
    // blind to a broker stop), so a failed read throws.
    const failing = makeAdapter([
      [is("/iserver/account/orders"), () => jsonResponse(500, {})],
    ]);
    await assert.rejects(failing.adapter.listOpenOrders(), {
      code: "IBKR_OPEN_ORDERS_UNREADABLE",
    });
  });

  it("does not call the ledger when listing fills (current ensureLedgerFx no-op)", async () => {
    const { adapter, calls } = makeAdapter(
      baseRoutes([
        [starts("/iserver/account/trades"), () => jsonResponse(200, [])],
      ]),
    );
    assert.deepEqual(await adapter.listFills(), []);
    assert.ok(
      calls.some(
        (c) =>
          c.path === `/iserver/account/trades?accountId=${ACCOUNT}&days=30`,
      ),
    );
    assert.equal(
      calls.some((c) => c.path.endsWith("/ledger")),
      false,
    );
  });

  it("resolves conids by ISIN first, filters non-equities and matches the exchange", async () => {
    const searchCalls = [];
    const { adapter } = makeAdapter([
      [
        starts("/iserver/secdef/search"),
        (p) => {
          searchCalls.push(p);
          if (p.includes("symbol=ISIN1")) return jsonResponse(200, []);
          return jsonResponse(200, [
            {
              conid: 1,
              companyHeader: "FORECASTX thing",
              sections: [{ secType: "STK" }],
            },
            {
              conid: 2,
              companyHeader: "Equinor (OSE)",
              sections: [{ secType: "OPT" }],
            },
            {
              conid: 3,
              companyHeader: "Equinor",
              sections: [{ secType: "STK", exchange: "OSE" }],
            },
          ]);
        },
      ],
    ]);
    const resolved = await adapter.resolveInstrumentConid(" eqnr.ol ", {
      isin: "ISIN1",
      currency: "NOK",
    });
    assert.deepEqual(resolved, {
      buydySymbol: "EQNR.OL",
      isin: "ISIN1",
      exchange: "OL",
      currency: "NOK",
      conid: 3,
      companyName: "Equinor",
      status: "resolved",
    });
    assert.deepEqual(searchCalls, [
      "/iserver/secdef/search?symbol=ISIN1&secType=STK&name=false",
      "/iserver/secdef/search?symbol=EQNR&secType=STK&name=false",
    ]);
    // cached
    await adapter.resolveInstrumentConid("EQNR.OL");
    assert.equal(searchCalls.length, 2);
  });

  it("tries a stripped numeric ticker and reports unresolved", async () => {
    const searchCalls = [];
    const { adapter } = makeAdapter([
      [
        starts("/iserver/secdef/search"),
        (p) => {
          searchCalls.push(p);
          return jsonResponse(200, []);
        },
      ],
    ]);
    const res = await adapter.resolveInstrumentConid("0700.HK");
    assert.deepEqual(res, {
      buydySymbol: "0700.HK",
      isin: null,
      exchange: "HK",
      currency: null,
      conid: null,
      status: "unresolved",
    });
    assert.deepEqual(searchCalls, [
      "/iserver/secdef/search?symbol=0700&secType=STK&name=false",
      "/iserver/secdef/search?symbol=700&secType=STK&name=false",
    ]);
    await assert.rejects(
      () => adapter.resolveInstrumentConid(""),
      /buydySymbol is required for resolveInstrumentConid/,
    );
  });

  it("distinguishes an empty lot contract search from HTTP and response errors", async () => {
    for (const [status, response, reason] of [
      [200, [], "ibkr_contract_no_match"],
      [500, { error: "search unavailable" }, "ibkr_contract_lookup_error"],
      [200, { error: "search unavailable" }, "ibkr_contract_lookup_error"],
    ]) {
      const { adapter } = makeAdapter([
        [starts("/iserver/secdef/search"), () => jsonResponse(status, response)],
      ]);
      assert.deepEqual(await adapter.getContractLot("AAPL.US"), { reason });
    }
  });

  it("previewOrder: risk refusal, unresolved conid, and what-if payload", async () => {
    const refused = makeAdapter(baseRoutes(), {
      adapterOptions: {
        evaluateRisk: () => ({ allowed: false, reasons: ["r1"] }),
      },
    });
    const order = {
      buydySymbol: "AAPL.US",
      side: "BUY",
      quantity: 2,
      limitPrice: 100,
    };
    assert.deepEqual(await refused.adapter.previewOrder(order), {
      simulated: true,
      risk: { allowed: false, reasons: ["r1"] },
      order,
      whatIf: null,
    });
    assert.equal(refused.calls.length, 0);

    const unresolved = makeAdapter(
      baseRoutes([
        [starts("/iserver/secdef/search"), () => jsonResponse(200, [])],
      ]),
    );
    const res = await unresolved.adapter.previewOrder(order);
    assert.deepEqual(res.risk, {
      allowed: false,
      reasons: ["conid_unresolved"],
    });

    const ok = makeAdapter(
      baseRoutes([
        [
          ends("/orders/whatif"),
          () => jsonResponse(200, { amount: { total: "1" } }),
        ],
      ]),
    );
    const preview = await ok.adapter.previewOrder({
      ...order,
      conid: 265598,
      stopLossPrice: 90,
      takeProfitPrice: 150,
    });
    assert.equal(preview.conid, 265598);
    assert.deepEqual(preview.whatIf, { amount: { total: "1" } });
    assert.deepEqual(preview.aligned, {
      quantity: 2,
      limitPrice: 100,
      stopLossPrice: 90,
      takeProfitPrice: 150,
      fairValue: null,
      singleLegOnly: false,
      currency: null,
      exchange: "US",
      snapshotAnchored: false,
      snapshotQuote: null,
    });
    const whatIfCall = ok.calls.find((c) => c.path.endsWith("/orders/whatif"));
    assert.equal(whatIfCall.path, `/iserver/account/${ACCOUNT}/orders/whatif`);
    assert.equal(whatIfCall.method, "POST");
    const body = JSON.parse(whatIfCall.body);
    assert.match(body.orders[0].cOID, /^whatif_265598_[0-9a-z]+$/);
    assert.equal(body.orders.length, 3);
    assert.deepEqual(
      ok.calls.map((c) => c.path),
      [
        "/portfolio/accounts",
        "/iserver/accounts",
        `/iserver/account/${ACCOUNT}/orders/whatif`,
      ],
    );
  });

  it("previewOrder converts a no-trading-permission 500 into IBKR_WHATIF_REJECTED", async () => {
    const { adapter } = makeAdapter(
      baseRoutes([
        [
          ends("/orders/whatif"),
          () => jsonResponse(500, { error: "No trading permissions" }),
        ],
      ]),
    );
    await assert.rejects(
      () =>
        adapter.previewOrder({
          buydySymbol: "X.US",
          conid: 9,
          side: "BUY",
          quantity: 1,
          limitPrice: 5,
        }),
      (err) =>
        err.code === "IBKR_WHATIF_REJECTED" &&
        err.statusCode === 500 &&
        err.message.startsWith(
          "IBKR order preflight rejected (X.US): IBKR Gateway 500",
        ),
    );
  });

  it("placeOrder: risk gate error, unresolved conid error", async () => {
    const refused = makeAdapter(baseRoutes(), {
      adapterOptions: {
        evaluateRisk: () => ({ allowed: false, reasons: ["a", "b"] }),
      },
    });
    await assert.rejects(
      () =>
        refused.adapter.placeOrder({
          buydySymbol: "AAPL.US",
          side: "BUY",
          quantity: 1,
          limitPrice: 10,
        }),
      (err) =>
        err.message === "IBKR order rejected by riskGate: a,b" &&
        err.statusCode === 400 &&
        err.code === undefined &&
        err.risk.reasons.length === 2,
    );

    const unresolved = makeAdapter(
      baseRoutes([
        [starts("/iserver/secdef/search"), () => jsonResponse(200, [])],
      ]),
    );
    await assert.rejects(
      () =>
        unresolved.adapter.placeOrder({
          buydySymbol: "NOPE.US",
          side: "BUY",
          quantity: 1,
          limitPrice: 10,
        }),
      (err) =>
        err.code === "IBKR_CONID_UNRESOLVED" &&
        err.statusCode === 400 &&
        err.message === "Unable to resolve IBKR conid for NOPE.US",
    );
  });

  it("placeOrder posts the exact bracket payload and returns the broker receipt", async () => {
    const { adapter, calls } = makeAdapter(
      baseRoutes([
        [
          ends("/orders"),
          () => jsonResponse(200, [{ order_id: "42", order_status: "Filled" }]),
        ],
      ]),
    );
    const res = await adapter.placeOrder({
      buydySymbol: "aapl.us",
      conid: 265598,
      side: "buy",
      quantity: 3,
      limitPrice: 100,
      stopLossPrice: 90,
      takeProfitPrice: 150,
      clientOrderId: "cid-1",
    });
    const orderCall = calls.find(
      (c) => c.path === `/iserver/account/${ACCOUNT}/orders`,
    );
    assert.deepEqual(JSON.parse(orderCall.body), {
      orders: [
        {
          acctId: ACCOUNT,
          conid: 265598,
          cOID: "cid-1",
          orderType: "LMT",
          side: "BUY",
          quantity: 3,
          price: 100,
          tif: "DAY",
          outsideRTH: false,
        },
        {
          acctId: ACCOUNT,
          conid: 265598,
          parentId: "cid-1",
          orderType: "STP",
          side: "SELL",
          quantity: 3,
          auxPrice: 90,
          tif: "GTC",
          outsideRTH: false,
        },
        {
          acctId: ACCOUNT,
          conid: 265598,
          parentId: "cid-1",
          orderType: "LMT",
          side: "SELL",
          quantity: 3,
          price: 150,
          tif: "GTC",
          outsideRTH: false,
        },
      ],
    });
    // Custom fetch skips what-if and snapshot calls.
    assert.deepEqual(
      calls.map((c) => c.path),
      [
        "/portfolio/accounts",
        "/iserver/accounts",
        `/iserver/account/${ACCOUNT}/orders`,
      ],
    );
    const { createdAt, ...rest } = res;
    assert.ok(createdAt instanceof Date);
    assert.deepEqual(rest, {
      broker: "ibkr-paper",
      accountId: ACCOUNT,
      conid: 265598,
      orderId: "42",
      buydySymbol: "AAPL.US",
      side: "BUY",
      orderType: "LMT",
      quantity: 3,
      limitPrice: 100,
      currency: null,
      usdLimitPrice: 100,
      stopLossPrice: 90,
      takeProfitPrice: 150,
      status: "filled",
      ibkrResponse: [{ order_id: "42", order_status: "Filled" }],
    });
  });

  it("placeOrder refuses a dangerous reply without confirming", async () => {
    const { adapter, calls } = makeAdapter(
      baseRoutes([
        [
          ends("/orders"),
          () =>
            jsonResponse(200, [
              {
                id: "r1",
                messageIds: ["o163"],
                message: ["exceeds the price percentage limit"],
              },
            ]),
        ],
      ]),
    );
    await assert.rejects(
      () =>
        adapter.placeOrder({
          buydySymbol: "AAPL.US",
          conid: 1,
          side: "BUY",
          quantity: 1,
          limitPrice: 10,
        }),
      (err) =>
        err.code === "IBKR_ORDER_WARNING_REFUSED" &&
        err.statusCode === 400 &&
        err.warningVerdict.reasonCode === "blocked_message_id:o163" &&
        err.message ===
          "IBKR order halted by precautionary warning (blocked_message_id:o163): exceeds the price percentage limit",
    );
    assert.equal(
      calls.some((c) => c.path.startsWith("/iserver/reply/")),
      false,
    );
  });

  it("placeOrder: an IBKR permission refusal becomes IBKR_VENUE_REFUSED with redacted text", async () => {
    const { adapter } = makeAdapter(
      baseRoutes([
        [
          ends("/orders"),
          () =>
            jsonResponse(200, {
              error:
                "No trading permissions for this exchange on account U1234567",
            }),
        ],
      ]),
    );
    await assert.rejects(
      () =>
        adapter.placeOrder({
          buydySymbol: "005930.KO",
          conid: 7,
          side: "BUY",
          quantity: 1,
          limitPrice: 10,
        }),
      (err) =>
        err.code === "IBKR_VENUE_REFUSED" &&
        err.venueReason === "ibkr_no_trading_permission" &&
        err.ibkrCode === "IBKR_ORDER_REJECTED" &&
        !err.ibkrMessage.includes("U1234567") &&
        err.ibkrMessage.includes("[account]"),
    );
  });

  it("placeOrder: an `{ error }` order response is a rejection, never a submitted order", async () => {
    const { adapter } = makeAdapter(
      baseRoutes([
        [
          ends("/orders"),
          () => jsonResponse(200, [{ error: "Order quantity is invalid" }]),
        ],
      ]),
    );
    await assert.rejects(
      () =>
        adapter.placeOrder({
          buydySymbol: "AAPL.US",
          conid: 1,
          side: "BUY",
          quantity: 1,
          limitPrice: 10,
        }),
      (err) => err.code === "IBKR_ORDER_REJECTED",
    );
  });

  it("placeOrder: a refused o354 (no market data) reply is a venue refusal", async () => {
    const { adapter } = makeAdapter(
      baseRoutes([
        [
          ends("/orders"),
          () =>
            jsonResponse(200, [
              {
                id: "r1",
                messageIds: ["o354"],
                message: ["You are submitting an order without market data."],
              },
            ]),
        ],
      ]),
    );
    await assert.rejects(
      () =>
        adapter.placeOrder({
          buydySymbol: "BHP.AU",
          conid: 9,
          side: "BUY",
          quantity: 1,
          limitPrice: 10,
        }),
      (err) =>
        err.code === "IBKR_VENUE_REFUSED" &&
        err.venueReason === "ibkr_no_market_data" &&
        err.ibkrCode === "IBKR_ORDER_WARNING_REFUSED",
    );
  });

  it("placeOrder confirms at most 3 safe replies", async () => {
    let replies = 0;
    const { adapter, calls } = makeAdapter(
      baseRoutes([
        [
          ends("/orders"),
          () =>
            jsonResponse(200, [
              { id: "r0", messageIds: ["o10331"], message: ["stop order"] },
            ]),
        ],
        [
          starts("/iserver/reply/"),
          () => {
            replies += 1;
            return jsonResponse(200, [
              {
                id: `r${replies}`,
                messageIds: ["o403"],
                message: ["fill immediately"],
              },
            ]);
          },
        ],
      ]),
    );
    const res = await adapter.placeOrder({
      buydySymbol: "AAPL.US",
      conid: 1,
      side: "BUY",
      quantity: 1,
      limitPrice: 10,
    });
    assert.equal(replies, 3);
    assert.deepEqual(
      calls
        .filter((c) => c.path.startsWith("/iserver/reply/"))
        .map((c) => [c.path, c.body]),
      [
        ["/iserver/reply/r0", '{"confirmed":true}'],
        ["/iserver/reply/r1", '{"confirmed":true}'],
        ["/iserver/reply/r2", '{"confirmed":true}'],
      ],
    );
    assert.equal(res.orderId, null);
    assert.equal(res.status, "submitted");
  });

  it("blocks an account missing from /iserver/accounts", async () => {
    const { adapter } = makeAdapter([
      [
        is("/portfolio/accounts"),
        () => jsonResponse(200, [{ accountId: ACCOUNT }]),
      ],
      [is("/iserver/accounts"), () => jsonResponse(200, { accounts: ["DU9"] })],
    ]);
    await assert.rejects(
      () =>
        adapter.placeOrder({
          buydySymbol: "AAPL.US",
          conid: 1,
          side: "BUY",
          quantity: 1,
          limitPrice: 10,
        }),
      (err) =>
        err.code === "IBKR_ACCOUNT_NOT_TRADEABLE" &&
        err.statusCode === 403 &&
        err.message ===
          `Configured IBKR_ACCOUNT_ID "${ACCOUNT}" is not in tradeable /iserver/accounts (DU9).`,
    );
    assert.equal(
      adapter.getSafetyStatus().accountRestriction.code,
      "IBKR_ACCOUNT_NOT_TRADEABLE",
    );
  });

  it("blocks a restricted portfolio account with a 403 error and latches it", async () => {
    const { adapter } = makeAdapter([
      [
        is("/portfolio/accounts"),
        () =>
          jsonResponse(200, [{ accountId: ACCOUNT, noClientTrading: true }]),
      ],
    ]);
    await assert.rejects(
      () => adapter.getAccountSummary(),
      (err) =>
        err.code === "IBKR_CLIENT_TRADING_RESTRICTED" && err.statusCode === 403,
    );
  });

  it("getSessionStatus maps auth status and errors", async () => {
    const ok = makeAdapter([
      [
        is("/iserver/auth/status"),
        () =>
          jsonResponse(200, {
            authenticated: true,
            connected: true,
            competing: false,
          }),
      ],
    ]);
    assert.deepEqual(await ok.adapter.getSessionStatus(), {
      reachable: true,
      authenticated: true,
      connected: true,
      competing: false,
      raw: { authenticated: true, connected: true, competing: false },
    });
    const bad = makeAdapter([
      [is("/iserver/auth/status"), () => jsonResponse(500, {})],
    ]);
    const res = await bad.adapter.getSessionStatus();
    assert.equal(res.reachable, false);
    assert.equal(res.error, "IBKR Gateway 500 /iserver/auth/status: {}");
  });

  it("ensureBrokerageSession posts ssodh init and records the outcome", async () => {
    const { adapter, calls } = makeAdapter([
      [
        is("/iserver/auth/ssodh/init"),
        () => jsonResponse(200, { authenticated: true }),
      ],
    ]);
    assert.deepEqual(await adapter.ensureBrokerageSession(), {
      attempted: true,
      authenticated: true,
    });
    assert.equal(
      calls[0].body,
      JSON.stringify({ publish: true, compete: false }),
    );

    const failing = makeAdapter([
      [
        is("/iserver/auth/ssodh/init"),
        () => jsonResponse(200, { authenticated: false }),
      ],
    ]);
    assert.deepEqual(await failing.adapter.ensureBrokerageSession(), {
      attempted: true,
      authenticated: false,
    });
    // 30-minute cooldown now active.
    assert.deepEqual(await failing.adapter.ensureBrokerageSession(), {
      attempted: false,
    });
  });

  it("tickleSession: healthy, 401 and rebuild sequence", async () => {
    const healthyBody = {
      iserver: {
        authStatus: { authenticated: true, connected: true, competing: false },
      },
    };
    const healthy = makeAdapter([
      [is("/tickle"), () => jsonResponse(200, healthyBody)],
    ]);
    assert.deepEqual(await healthy.adapter.tickleSession(), healthyBody);

    const lost = makeAdapter([[is("/tickle"), () => jsonResponse(401, {})]]);
    assert.deepEqual(await lost.adapter.tickleSession(), {
      sessionLost: true,
      rateLimited: false,
      tickleStatus: 401,
      iserver: {
        authStatus: {
          authenticated: false,
          connected: false,
          competing: false,
        },
      },
    });

    let tickles = 0;
    const rebuild = makeAdapter([
      [
        is("/tickle"),
        () => {
          tickles += 1;
          if (tickles === 1) {
            return jsonResponse(200, {
              ssoExpires: 1000,
              iserver: {
                authStatus: { authenticated: false, connected: false },
              },
            });
          }
          if (tickles === 2) {
            return jsonResponse(200, {
              iserver: {
                authStatus: { authenticated: false, connected: true },
              },
            });
          }
          return jsonResponse(200, healthyBody);
        },
      ],
    ]);
    const out = await rebuild.adapter.tickleSession();
    assert.deepEqual(out, healthyBody);
    assert.deepEqual(
      rebuild.calls.map((c) => `${c.method} ${c.path}`),
      [
        "POST /tickle",
        "GET /sso/validate",
        "POST /iserver/reauthenticate",
        "POST /tickle",
        "POST /iserver/auth/ssodh/init",
        "POST /tickle",
      ],
    );
    assert.equal(rebuild.adapter.getSafetyStatus().ssodhCoolingDown, false);
  });

  it("tickleSession and getSessionStatus short-circuit while rate limited", async () => {
    const { adapter, calls } = makeAdapter([
      [is("/tickle"), () => jsonResponse(429, {})],
    ]);
    const first = await adapter.tickleSession();
    assert.equal(first.rateLimited, true);
    const second = await adapter.tickleSession();
    assert.equal(second.tickleStatus, 429);
    assert.equal(typeof second.penaltyUntil, "string");
    const status = await adapter.getSessionStatus();
    assert.equal(status.rateLimited, true);
    assert.equal(
      status.error,
      `Rate-limit cooldown active until ${status.penaltyUntil}`,
    );
    assert.equal(calls.length, 1);
    await assert.rejects(adapter.listOpenOrders(), {
      code: "IBKR_OPEN_ORDERS_UNREADABLE",
    });
  });

  it("calls onUnauthorized once on a 401", async () => {
    let notified = 0;
    const { adapter } = makeAdapter(
      [[ends("/summary"), () => jsonResponse(401, {})]],
      {
        adapterOptions: {
          onUnauthorized: () => {
            notified += 1;
          },
        },
      },
    );
    await assert.rejects(() => adapter.getAccountSummary(), /IBKR Gateway 401/);
    await new Promise((r) => setImmediate(r));
    assert.equal(notified, 1);
  });

  it("readLastPrice returns null with a custom fetch (no snapshot calls)", async () => {
    const { adapter, calls } = makeAdapter([]);
    assert.equal(await adapter.readLastPrice(1), null);
    assert.equal(calls.length, 0);
  });
});
