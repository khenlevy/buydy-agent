import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertIbkrGatewayHost,
  assertTradingModeAccountMatch,
  buildIbkrOrderPayload,
  buildLockedIbkrGatewayConfYaml,
  classifyIbkrOrderReply,
  createIbkrBrokerAdapter,
  resolveIbkrEndpointPacingRule,
  validateIbkrPortfolioAccounts,
} from "../../src/index.js";

describe("@buydy/se-ibkr zero-harm safety, pacing, and order reply guards", () => {
  it("enforces loopback IBKR gateway host by default", () => {
    const parsed = assertIbkrGatewayHost("https://127.0.0.1:5000");
    assert.equal(parsed.hostname, "127.0.0.1");

    assert.throws(
      () => assertIbkrGatewayHost("https://10.0.0.15:5000"),
      /IBKR_NON_LOOPBACK_BLOCKED|Security gate blocked/
    );
  });

  it("blocks non-paper account IDs when tradingMode is paper", () => {
    assert.equal(assertTradingModeAccountMatch("DU1234567", "paper"), "DU1234567");
    assert.throws(
      () => assertTradingModeAccountMatch("U9999999", "paper"),
      /IBKR_PAPER_MODE_MISMATCH|Safety block/
    );
  });

  it("accepts a live account in live mode and rejects a paper account", () => {
    assert.equal(assertTradingModeAccountMatch("U9999999", "live"), "U9999999");
    assert.throws(
      () => assertTradingModeAccountMatch("DU1234567", "live"),
      /IBKR_LIVE_MODE_MISMATCH|Safety block/
    );
  });

  it("builds whole-share bracket LMT+STP+LMT order payload and blocks fractional shares", () => {
    const payload = buildIbkrOrderPayload({
      accountId: "DU1234567",
      conid: 265598,
      order: {
        clientOrderId: "buydy_test_1",
        side: "BUY",
        quantity: 10,
        limitPrice: 180,
        stopLossPrice: 165,
        takeProfitPrice: 210,
      },
    });
    assert.equal(payload.orders.length, 3);
    assert.equal(payload.orders[0].orderType, "LMT");
    assert.equal(payload.orders[0].outsideRTH, false);
    assert.equal(payload.orders[1].orderType, "STP");
    assert.equal(payload.orders[1].parentId, "buydy_test_1");
    assert.equal(payload.orders[1].side, "SELL");
    assert.equal(payload.orders[2].orderType, "LMT");
    assert.equal(payload.orders[2].price, 210);

    assert.throws(
      () =>
        buildIbkrOrderPayload({
          accountId: "DU1234567",
          conid: 265598,
          order: { side: "BUY", quantity: 1.5, limitPrice: 180 },
        }),
      (err) => err?.code === "IBKR_FRACTIONAL_QUANTITY_BLOCKED"
    );
  });

  it("generates locked-down conf.yaml restricted to 127.0.0.1", () => {
    const yaml = buildLockedIbkrGatewayConfYaml({ listenPort: 5000 });
    assert.ok(yaml.includes("listenPort: 5000"));
    assert.ok(yaml.includes("- 127.0.0.1"));
  });

  it("maps IBKR endpoint pacing rules with safety margin above official limits", () => {
    assert.equal(resolveIbkrEndpointPacingRule("/iserver/account/orders").minIntervalMs, 5500);
    assert.equal(resolveIbkrEndpointPacingRule("/iserver/trades").minIntervalMs, 5500);
    assert.equal(resolveIbkrEndpointPacingRule("/portfolio/accounts").minIntervalMs, 5500);
    assert.equal(resolveIbkrEndpointPacingRule("/tickle").minIntervalMs, 10000);
    assert.equal(resolveIbkrEndpointPacingRule("/sso/validate").minIntervalMs, 65000);
  });

  it("primes /portfolio/accounts + /iserver/accounts and confirms safe precautionary notices atomically", async () => {
    const calls = [];
    const mockFetch = async (url, init = {}) => {
      calls.push({ url, method: init.method || "GET" });
      if (url.endsWith("/portfolio/accounts")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify([
              { accountId: "DU1234567", clearingStatus: "O", noClientTrading: false, type: "DEMO" },
            ]),
        };
      }
      if (url.endsWith("/iserver/accounts")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ accounts: ["DU1234567"] }),
        };
      }
      if (url.endsWith("/orders")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify([{ id: "warn_reply_99", message: ["Price collar notice"] }]),
        };
      }
      if (url.endsWith("/iserver/reply/warn_reply_99")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify([{ order_id: "987654", order_status: "Submitted" }]),
        };
      }
      return { ok: true, status: 200, text: async () => "{}" };
    };

    const adapter = createIbkrBrokerAdapter({
      accountId: "DU1234567",
      tradingMode: "paper",
      fetchFn: mockFetch,
    });

    const res = await adapter.placeOrder({
      buydySymbol: "AAPL.US",
      conid: 265598,
      side: "BUY",
      orderType: "LMT",
      quantity: 5,
      limitPrice: 180,
    });

    assert.equal(res.status, "submitted");
    assert.equal(res.ibkrResponse[0].order_id, "987654");
    assert.ok(calls.some((c) => c.url.endsWith("/portfolio/accounts")));
    assert.ok(calls.some((c) => c.url.endsWith("/iserver/accounts")));
    assert.ok(calls.some((c) => c.url.endsWith("/iserver/reply/warn_reply_99")));

    // Immediate duplicate symbol+side order is blocked by duplicate-order cooldown (never force-retry)
    await assert.rejects(
      () =>
        adapter.placeOrder({
          buydySymbol: "AAPL.US",
          conid: 265598,
          side: "BUY",
          orderType: "LMT",
          quantity: 5,
          limitPrice: 180,
        }),
      (err) => err?.code === "IBKR_DUPLICATE_ORDER_COOLDOWN"
    );
  });

  it("refuses dangerous IBKR warnings and confirms a known-safe stop notice on any account", async () => {
    assert.equal(
      classifyIbkrOrderReply(
        { id: "w1", messageIds: ["o354"], message: ["Submitting order without market data"] },
        {}
      ).confirmAllowed,
      false
    );
    assert.equal(
      classifyIbkrOrderReply(
        { id: "w1b", messageIds: ["o354"], message: ["Submitting order without market data"] },
        { priceValidatedByBuydy: true }
      ).confirmAllowed,
      true
    );
    assert.equal(
      classifyIbkrOrderReply(
        {
          id: "w1c",
          messageIds: ["o383"],
          message: [
            'The following order "BUY 24318 WAF ASX @ 3.04" size exceeds the Size Limit of 500. Are you sure you want to submit this order?',
          ],
        },
        { priceValidatedByBuydy: true }
      ).confirmAllowed,
      true
    );
    assert.equal(
      classifyIbkrOrderReply(
        {
          id: "w1d",
          messageIds: ["o383"],
          message: [
            'The following order "BUY 24318 WAF ASX @ 3.04" size exceeds the Size Limit of 500.',
          ],
        },
        {}
      ).confirmAllowed,
      false
    );
    assert.equal(
      classifyIbkrOrderReply(
        { id: "w2", message: ["Insufficient margin to place this order"] },
        {}
      ).confirmAllowed,
      false
    );
    assert.equal(
      classifyIbkrOrderReply(
        { id: "w3", messageIds: ["o10331"], message: ["You are about to submit a stop order."] },
        {}
      ).confirmAllowed,
      true
    );
  });

  it("halts immediately on 401 and trips 15-minute circuit breaker on 429 with zero retries", async () => {
    let hits401 = 0;
    const adapter401 = createIbkrBrokerAdapter({
      accountId: "DU1234567",
      tradingMode: "paper",
      fetchFn: async () => {
        hits401 += 1;
        return { ok: false, status: 401, text: async () => '{"error":"unauthorized"}' };
      },
    });
    await assert.rejects(() => adapter401.getAccountSummary(), /401/);
    assert.equal(hits401, 1); // Zero retries on 401!
    await assert.rejects(
      () => adapter401.getPositions(),
      (err) => err?.code === "IBKR_SESSION_LOGGED_OUT"
    );
    assert.equal(hits401, 1); // Subsequent non-probe calls short-circuit locally without touching gateway!

    let hits429 = 0;
    const adapter429 = createIbkrBrokerAdapter({
      accountId: "DU1234567",
      tradingMode: "paper",
      fetchFn: async () => {
        hits429 += 1;
        return { ok: false, status: 429, text: async () => '{"error":"Too Many Requests"}' };
      },
    });
    const tickle = await adapter429.tickleSession();
    assert.equal(tickle.rateLimited, true);
    assert.equal(hits429, 1);
    await assert.rejects(
      () => adapter429.getAccountSummary(),
      (err) => err?.code === "IBKR_RATE_LIMIT_PENALTY_BOX"
    );
    assert.equal(hits429, 1); // Zero gateway calls while 15m penalty box is open!
  });

  it("blocks accounts with noClientTrading=true or IBKR Lite restrictions", () => {
    const restricted = validateIbkrPortfolioAccounts(
      [{ accountId: "DU1234567", clearingStatus: "O", noClientTrading: true }],
      "DU1234567"
    );
    assert.equal(restricted.ok, false);
    assert.equal(restricted.code, "IBKR_CLIENT_TRADING_RESTRICTED");

    const lite = validateIbkrPortfolioAccounts(
      [{ accountId: "DU1234567", clearingStatus: "O", tradingType: "IBKR LITE" }],
      "DU1234567"
    );
    assert.equal(lite.ok, true);
    assert.equal(lite.isLite, true);
  });
});
