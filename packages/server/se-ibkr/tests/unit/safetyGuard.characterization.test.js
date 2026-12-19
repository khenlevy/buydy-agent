import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  alignOrderToContractRules,
  asWhatIfPermissionError,
  classifyIbkrOrderReply,
  createIbkrOrderSubmissionGuard,
  createIbkrPacer,
  createIbkrSafetyCircuit,
  parseIbkrSnapshotField,
  readPersistedIbkrSafetyState,
  reconcileOrderWithMarketSnapshot,
  resolveIbkrEndpointPacingRule,
  resolveIbkrSafetyStatePath,
  roundToIbkrTick,
  sanitizeIbkrClientOrderId,
  validateIbkrPortfolioAccounts,
  writePersistedIbkrSafetyState,
} from "../../src/index.js";
import { resolveTickForPrice } from "../../src/ibkrSafetyGuard.js";

function tmpStatePath() {
  return path.join(os.tmpdir(), `ibkr-safety-char-${process.pid}-${Math.random()}.json`);
}

describe("resolveIbkrEndpointPacingRule table", () => {
  it("maps every documented endpoint", () => {
    const cases = [
      ["/iserver/account/orders?x=1", "iserver:orders:list", 5_500],
      ["/iserver/orders", "iserver:orders:list", 5_500],
      ["/iserver/account/trades", "iserver:trades", 5_500],
      ["/iserver/trades", "iserver:trades", 5_500],
      ["/iserver/account/pnl/partitioned", "iserver:pnl", 5_500],
      ["/portfolio/accounts", "portfolio:portfolio/accounts", 5_500],
      ["/PORTFOLIO/SUBACCOUNTS", "portfolio:portfolio/subaccounts", 5_500],
      ["/tickle", "session:tickle", 10_000],
      ["/sso/validate", "session:sso_validate", 65_000],
      ["/portal/sso/validate", "session:sso_validate", 65_000],
      ["/iserver/marketdata/history?conid=1", "iserver:md:history", 1_500],
      ["/iserver/scanner/params", "iserver:scanner:params", 930_000],
      ["/pa/performance", "pa:/pa/performance", 930_000],
      ["/iserver/scanner/run", "1rps:/iserver/scanner/run", 1_200],
      ["/fyi/unreadnumber", "1rps:/fyi/unreadnumber", 1_200],
      ["/iserver/accounts", "general:/iserver/accounts", 0],
      [undefined, "general:", 0],
    ];
    for (const [input, bucket, minIntervalMs] of cases) {
      assert.deepEqual(resolveIbkrEndpointPacingRule(input), { bucket, minIntervalMs }, input);
    }
  });
});

describe("createIbkrPacer", () => {
  function fakeClock() {
    let now = 10_000;
    const sleeps = [];
    return {
      nowFn: () => now,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
      advance: (ms) => {
        now += ms;
      },
      sleeps,
    };
  }

  it("spaces requests globally and per endpoint", async () => {
    const clock = fakeClock();
    const pacer = createIbkrPacer({
      nowFn: clock.nowFn,
      sleepFn: clock.sleepFn,
    });
    await pacer.schedule("/iserver/account/orders", "GET", async () => 1);
    await pacer.schedule("/iserver/accounts", "GET", async () => 2);
    assert.deepEqual(clock.sleeps, [200]);
    await pacer.schedule("/iserver/account/orders", "GET", async () => 3);
    assert.deepEqual(clock.sleeps, [200, 5_300]);
  });

  it("paces POST /tickle by endpoint but not other writes", async () => {
    const clock = fakeClock();
    const pacer = createIbkrPacer({
      nowFn: clock.nowFn,
      sleepFn: clock.sleepFn,
      minGlobalSpacingMs: 0,
    });
    await pacer.schedule("/tickle", "POST", async () => 1);
    await pacer.schedule("/tickle", "POST", async () => 1);
    assert.deepEqual(clock.sleeps, [10_000]);
    await pacer.schedule("/iserver/reply/x", "POST", async () => 1);
    await pacer.schedule("/iserver/reply/x", "POST", async () => 1);
    assert.deepEqual(clock.sleeps, [10_000]);
  });

  it("throws IBKR_PACING_COOLDOWN when an endpoint wait exceeds 15s", async () => {
    const clock = fakeClock();
    const pacer = createIbkrPacer({
      nowFn: clock.nowFn,
      sleepFn: clock.sleepFn,
    });
    await pacer.schedule("/sso/validate", "GET", async () => 1);
    await assert.rejects(
      () => pacer.schedule("/sso/validate", "GET", async () => 1),
      (err) =>
        err.code === "IBKR_PACING_COOLDOWN" &&
        err.statusCode === 429 &&
        err.message ===
          "IBKR pacing guard blocked GET /sso/validate: endpoint requires 65s cooldown before next call."
    );
    // a failed step does not wedge the queue
    assert.equal(await pacer.schedule("/x", "GET", async () => "ok"), "ok");
  });

  it("enforces max requests per second", async () => {
    const clock = fakeClock();
    const pacer = createIbkrPacer({
      nowFn: clock.nowFn,
      sleepFn: clock.sleepFn,
      minGlobalSpacingMs: 0,
      maxReqPerSec: 2,
    });
    await pacer.schedule("/a", "GET", async () => 1);
    await pacer.schedule("/b", "GET", async () => 1);
    await pacer.schedule("/c", "GET", async () => 1);
    assert.deepEqual(clock.sleeps, [1_005]);
  });

  it("rejects when the queue depth ceiling is reached", async () => {
    const pacer = createIbkrPacer({ minGlobalSpacingMs: 0, maxQueueDepth: 1 });
    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    const first = pacer.runExclusive(() => gate);
    assert.equal(pacer.getQueuedCount(), 1);
    await assert.rejects(
      () => pacer.schedule("/x", "GET", async () => 1),
      (err) =>
        err.code === "IBKR_QUEUE_OVERFLOW" &&
        err.statusCode === 429 &&
        err.message ===
          "IBKR request queue depth (1) exceeded safety ceiling (1); refusing to queue more requests."
    );
    release("done");
    assert.equal(await first, "done");
    await new Promise((r) => setImmediate(r));
    assert.equal(pacer.getQueuedCount(), 0);
  });

  it("runs exclusive blocks serially", async () => {
    const pacer = createIbkrPacer({
      minGlobalSpacingMs: 0,
      enableEndpointPacing: false,
    });
    const order = [];
    const a = pacer.runExclusive(async (step) => {
      await step("/a", "GET", async () => order.push("a1"));
      await new Promise((r) => setTimeout(r, 5));
      await step("/a", "GET", async () => order.push("a2"));
    });
    const b = pacer.schedule("/b", "GET", async () => order.push("b"));
    await Promise.all([a, b]);
    assert.deepEqual(order, ["a1", "a2", "b"]);
  });
});

describe("createIbkrSafetyCircuit", () => {
  it("opens a 15-minute penalty box on 429 and persists it", () => {
    let now = 1_000_000;
    const file = tmpStatePath();
    const circuit = createIbkrSafetyCircuit({
      stateFilePath: file,
      nowFn: () => now,
    });
    circuit.recordHttpResult("/tickle", 429);
    const snap = circuit.getSnapshot();
    assert.equal(snap.rateLimited, true);
    assert.equal(snap.penaltyRemainingMs, 15 * 60 * 1000);
    assert.equal(readPersistedIbkrSafetyState(file).lastRateLimitPath, "/tickle");
    assert.throws(
      () => circuit.assertRequestAllowed("/x", { isStatusProbe: true }),
      (err) => err.code === "IBKR_RATE_LIMIT_PENALTY_BOX" && err.statusCode === 429
    );
    // a second circuit reading the same file sees the penalty
    const other = createIbkrSafetyCircuit({
      stateFilePath: file,
      nowFn: () => now,
    });
    assert.equal(other.getSnapshot().rateLimited, true);
    now += 15 * 60 * 1000;
    assert.equal(circuit.getSnapshot().rateLimited, false);
    fs.rmSync(file, { force: true });
  });

  it("halts non-probe calls on 401 and competing sessions", () => {
    const circuit = createIbkrSafetyCircuit({ stateFilePath: false });
    circuit.recordHttpResult("/x", 401);
    assert.throws(
      () => circuit.assertRequestAllowed("/x"),
      (err) => err.code === "IBKR_SESSION_LOGGED_OUT" && err.statusCode === 401
    );
    circuit.assertRequestAllowed("/x", { isStatusProbe: true });
    circuit.recordHttpResult("/tickle", 200, {
      iserver: { authStatus: { authenticated: true, connected: true } },
    });
    circuit.assertRequestAllowed("/x");

    circuit.recordHttpResult("/tickle", 200, {
      iserver: { authStatus: { competing: true } },
    });
    assert.throws(
      () => circuit.assertRequestAllowed("/x"),
      (err) => err.code === "IBKR_COMPETING_SESSION" && err.statusCode === 409
    );
    circuit.recordHttpResult("/iserver/auth/status", 200, { competing: false });
    circuit.assertRequestAllowed("/x");
  });

  it("latches account restrictions for order actions only", () => {
    const circuit = createIbkrSafetyCircuit({ stateFilePath: false });
    circuit.recordAccountRestriction("CODE_X", "msg");
    circuit.assertRequestAllowed("/x");
    assert.throws(
      () => circuit.assertRequestAllowed("/x", { isOrderAction: true }),
      (err) =>
        err.code === "CODE_X" &&
        err.statusCode === 403 &&
        err.message === "IBKR order blocked by account safety restriction (CODE_X): msg"
    );
  });

  it("uses a 30-minute ssodh cooldown or 3 minutes with an active SSO", () => {
    let now = 5_000_000;
    const circuit = createIbkrSafetyCircuit({
      stateFilePath: false,
      nowFn: () => now,
    });
    assert.equal(circuit.canAttemptSsodhInit(), true);
    circuit.recordSsodhInitOutcome(false, { activeSso: true });
    assert.equal(circuit.canAttemptSsodhInit(), false);
    now += 3 * 60 * 1000;
    assert.equal(circuit.canAttemptSsodhInit(), true);
    circuit.recordSsodhInitOutcome(false);
    now += 29 * 60 * 1000;
    assert.equal(circuit.canAttemptSsodhInit(), false);
    circuit.recordSsodhInitOutcome(true);
    assert.equal(circuit.canAttemptSsodhInit(), true);
  });

  it("tracks iserver activity only for authenticated iserver traffic", () => {
    let now = 9_000;
    const circuit = createIbkrSafetyCircuit({
      stateFilePath: false,
      nowFn: () => now,
    });
    circuit.recordHttpResult("/portfolio/x", 200, {});
    assert.equal(circuit.getSnapshot().lastIserverActivityAtMs, 0);
    circuit.recordHttpResult("/iserver/accounts", 200, { accounts: [] });
    assert.equal(circuit.getSnapshot().lastIserverActivityAtMs, 9_000);
    now = 10_000;
    circuit.recordHttpResult("/iserver/auth/status", 200, {
      authenticated: false,
    });
    assert.equal(circuit.getSnapshot().lastIserverActivityAtMs, 9_000);
  });

  it("clears sessionLost from a recent sessionHealthyAt on disk", () => {
    const file = tmpStatePath();
    const now = Date.now();
    const circuit = createIbkrSafetyCircuit({
      stateFilePath: file,
      nowFn: () => now,
    });
    circuit.recordHttpResult("/x", 403);
    assert.equal(circuit.getSnapshot().sessionLost, true);
    writePersistedIbkrSafetyState(file, {
      sessionHealthyAt: new Date(now - 1000).toISOString(),
    });
    assert.equal(circuit.getSnapshot().sessionLost, false);
    fs.rmSync(file, { force: true });
  });
});

describe("safety state file helpers", () => {
  it("resolves paths and round-trips state", () => {
    assert.equal(resolveIbkrSafetyStatePath(false), null);
    assert.equal(resolveIbkrSafetyStatePath("  /tmp/a.json "), "/tmp/a.json");
    assert.match(String(resolveIbkrSafetyStatePath()), /ibkr-safety-state\.json$/);
    assert.deepEqual(readPersistedIbkrSafetyState(null), {});
    assert.equal(writePersistedIbkrSafetyState(null, {}), null);
    const file = tmpStatePath();
    const written = writePersistedIbkrSafetyState(file, { a: 1 });
    assert.equal(written.a, 1);
    assert.equal(typeof written.updatedAt, "string");
    writePersistedIbkrSafetyState(file, { b: 2 });
    const read = readPersistedIbkrSafetyState(file);
    assert.equal(read.a, 1);
    assert.equal(read.b, 2);
    fs.writeFileSync(file, "not json");
    assert.deepEqual(readPersistedIbkrSafetyState(file), {});
    fs.rmSync(file, { force: true });
  });
});

describe("validateIbkrPortfolioAccounts", () => {
  it("covers empty, string lists, missing and not-open accounts", () => {
    assert.deepEqual(validateIbkrPortfolioAccounts(null, "DU1"), {
      ok: true,
      account: null,
      isLite: false,
    });
    assert.deepEqual(validateIbkrPortfolioAccounts({ accounts: [" du1 "] }, "DU1"), {
      ok: true,
      account: null,
      isLite: false,
    });
    assert.deepEqual(validateIbkrPortfolioAccounts([{ id: "DU2" }], "du1"), {
      ok: false,
      code: "IBKR_ACCOUNT_NOT_IN_SESSION",
      message:
        'Configured IBKR_ACCOUNT_ID "DU1" is not present in the logged-in gateway session accounts.',
    });
    assert.deepEqual(validateIbkrPortfolioAccounts([{ id: "DU1", clearingStatus: "c" }], "DU1"), {
      ok: false,
      code: "IBKR_ACCOUNT_NOT_OPEN",
      message: 'IBKR account "DU1" clearingStatus is "C" (expected "O" Open).',
    });
    const okAcct = { accountId: "DU1", desc: "x" };
    assert.deepEqual(validateIbkrPortfolioAccounts([okAcct], "DU1"), {
      ok: true,
      account: okAcct,
      isLite: false,
    });
  });
});

describe("classifyIbkrOrderReply", () => {
  const verdict = (item, opts = {}) => classifyIbkrOrderReply(item, opts);

  it("returns each reason code", () => {
    assert.deepEqual(verdict({ messageId: "o403", message: "fill immediately" }), {
      confirmAllowed: true,
      reasonCode: "safe_precautionary_notice",
      messageIds: ["o403"],
      messages: ["fill immediately"],
    });
    assert.equal(
      verdict({ messageIds: ["o403"] }, { autoConfirmOrderWarnings: false }).reasonCode,
      "auto_confirm_disabled"
    );
    assert.equal(verdict({ messageIds: ["o403", "p12"] }).reasonCode, "blocked_message_id:p12");
    assert.equal(
      verdict({ messageIds: ["o383", "o403"] }, { priceValidatedByBuydy: true }).reasonCode,
      "tranche_share_count"
    );
    assert.equal(
      verdict({ message: ["Short sale requires a locate"] }).reasonCode,
      "dangerous_warning_text"
    );
    assert.equal(
      verdict({ message: ["Market data is not available"] }).reasonCode,
      "blocked_message_id:o354"
    );
    assert.equal(
      verdict({ message: ["market data is not available"] }, { priceValidatedByBuydy: true })
        .reasonCode,
      "buydy_eodhd_price_validated_no_ibkr_stream"
    );
    assert.equal(
      verdict({ messageIds: ["o999"], message: ["?"] }).reasonCode,
      "unrecognized_order_warning"
    );
    assert.equal(verdict({}).reasonCode, "unrecognized_order_warning");
    assert.equal(verdict({ message: ["Price collar applied"] }).confirmAllowed, true);
  });
});

describe("asWhatIfPermissionError", () => {
  it("rewrites only no-trading-permission errors", () => {
    const plain = new Error("IBKR Gateway 503 /x: busy");
    assert.equal(asWhatIfPermissionError(plain, "A"), plain);
    const perm = Object.assign(new Error("No trading permissions for this"), {
      statusCode: 500,
    });
    const out = asWhatIfPermissionError(perm);
    assert.equal(out.code, "IBKR_WHATIF_REJECTED");
    assert.equal(out.statusCode, 500);
    assert.equal(
      out.message,
      "IBKR order preflight rejected (order): No trading permissions for this"
    );
    assert.equal(asWhatIfPermissionError(new Error("no trading permission")).statusCode, 500);
  });
});

describe("sanitizeIbkrClientOrderId", () => {
  it("cleans and truncates, with a fallback", () => {
    assert.equal(sanitizeIbkrClientOrderId("a b!c", 1), "a_b_c");
    assert.equal(sanitizeIbkrClientOrderId("x".repeat(50), 1).length, 40);
    assert.equal(sanitizeIbkrClientOrderId(null, 7, 36), "buydy_7_10");
    assert.equal(sanitizeIbkrClientOrderId("   ", 7, 36), "buydy_7_10");
  });
});

describe("createIbkrOrderSubmissionGuard", () => {
  it("validates shape and enforces cooldown and hourly cap", () => {
    let now = 1;
    const guard = createIbkrOrderSubmissionGuard({
      nowFn: () => now,
      maxOrdersPerHour: 2,
      symbolCooldownMs: 60_000,
    });
    assert.throws(
      () => guard.validateOrderShape({ quantity: 1, limitPrice: 0 }),
      (err) =>
        err.code === "IBKR_INVALID_LIMIT_PRICE" &&
        err.message === "IBKR LMT order requires positive limitPrice (received 0)."
    );
    assert.throws(
      () =>
        guard.validateOrderShape({
          quantity: 1,
          limitPrice: 1,
          orderType: "mkt",
        }),
      (err) =>
        err.code === "IBKR_UNSUPPORTED_ORDER_TYPE" &&
        err.message === "IBKR safety guard permits LMT parent orders only (received MKT)."
    );
    assert.throws(
      () => guard.validateOrderShape({ quantity: 1.5, limitPrice: 1 }),
      (err) => err.code === "IBKR_FRACTIONAL_QUANTITY_BLOCKED"
    );
    const order = {
      quantity: 1,
      limitPrice: 1,
      side: "buy",
      buydySymbol: "a.us",
    };
    guard.assertCanSubmitOrder(order, 5);
    guard.recordOrderAttempt(order, 5);
    now = 1_001;
    assert.throws(
      () => guard.assertCanSubmitOrder(order, 5),
      (err) =>
        err.code === "IBKR_DUPLICATE_ORDER_COOLDOWN" &&
        err.statusCode === 409 &&
        err.message ===
          "IBKR duplicate-order guard blocked repeat BUY on 5 (59s cooldown remaining — never force-retry orders)."
    );
    guard.assertCanSubmitOrder({ ...order, side: "SELL" }, 5);
    guard.recordOrderAttempt({ ...order, side: "SELL" }, 5);
    assert.throws(
      () => guard.assertCanSubmitOrder(order, 6),
      (err) => err.code === "IBKR_HOURLY_ORDER_CAP_EXCEEDED" && err.statusCode === 429
    );
    now = 3_600_001;
    guard.assertCanSubmitOrder(order, 6);
  });
});

describe("tick rounding", () => {
  const ladder = {
    incrementRules: [
      { lowerEdge: 0, increment: 0.01 },
      { lowerEdge: 10, increment: 0.05 },
      { lowerEdge: 100, increment: 1 },
    ],
  };

  it("resolves tiers and digits", () => {
    assert.deepEqual(resolveTickForPrice(5, ladder), {
      increment: 0.01,
      digits: 2,
    });
    assert.deepEqual(resolveTickForPrice(50, ladder), {
      increment: 0.05,
      digits: 2,
    });
    assert.deepEqual(resolveTickForPrice(500, ladder), {
      increment: 1,
      digits: 0,
    });
    assert.deepEqual(resolveTickForPrice(5, { increment: 0.5, incrementDigits: 1 }), {
      increment: 0.5,
      digits: 1,
    });
    assert.deepEqual(resolveTickForPrice(5, {}), {
      increment: null,
      digits: null,
    });
  });

  it("rounds to ticks and re-checks tier crossings", () => {
    assert.equal(roundToIbkrTick(0, 0.01), null);
    assert.equal(roundToIbkrTick(1.234, null), 1.23);
    assert.equal(roundToIbkrTick(12.37, ladder), 12.35);
    assert.equal(roundToIbkrTick(99.98, ladder), 100);
    assert.equal(roundToIbkrTick(0.001, 0.01), 0.01);
    assert.equal(roundToIbkrTick(3.14159, 0.0001), 3.1416);
    assert.equal(roundToIbkrTick(7, 2, 0), 8);
  });
});

describe("alignOrderToContractRules", () => {
  const usdContract = {
    exchange: "NASDAQ",
    currency: "USD",
    rules: { increment: 0.01 },
  };

  it("keeps bracket legs on US contracts and nudges invalid stop/target", () => {
    const aligned = alignOrderToContractRules(
      {
        buydySymbol: "AAPL.US",
        side: "BUY",
        quantity: 10,
        limitPrice: 100,
        stopLossPrice: 101,
        takeProfitPrice: 99,
      },
      usdContract
    );
    assert.deepEqual(aligned, {
      quantity: 10,
      limitPrice: 100,
      stopLossPrice: 99.99,
      takeProfitPrice: 100.01,
      fairValue: null,
      singleLegOnly: false,
      currency: "USD",
      exchange: "NASDAQ",
    });
    const sell = alignOrderToContractRules(
      {
        buydySymbol: "AAPL.US",
        side: "SELL",
        quantity: 10,
        limitPrice: 100,
        stopLossPrice: 99,
        takeProfitPrice: 101,
      },
      usdContract
    );
    assert.equal(sell.stopLossPrice, 100.01);
    assert.equal(sell.takeProfitPrice, 99.99);
  });

  it("drops legs on single-leg venues and by suffix", () => {
    const hk = alignOrderToContractRules(
      {
        buydySymbol: "0700.HK",
        side: "BUY",
        quantity: 250,
        nativeLimitPrice: 300,
        priceCurrency: "HKD",
        stopLossPrice: 1,
      },
      {
        exchange: "SEHK",
        currency: "HKD",
        rules: { sizeIncrement: 100, increment: 0.2 },
      }
    );
    assert.equal(hk.quantity, 200);
    assert.equal(hk.stopLossPrice, null);
    assert.equal(hk.singleLegOnly, true);
    const bySuffix = alignOrderToContractRules(
      { buydySymbol: "X.DE", side: "BUY", quantity: 1, limitPrice: 5 },
      null
    );
    assert.equal(bySuffix.singleLegOnly, true);
    assert.equal(bySuffix.exchange, "DE");
    assert.equal(bySuffix.currency, null);
  });

  it("throws on ineligible accounts, lots and currencies", () => {
    assert.throws(
      () =>
        alignOrderToContractRules(
          { buydySymbol: "A.US", quantity: 1, limitPrice: 1 },
          { rules: { canTradeAcctIds: ["DU2"] } },
          { accountId: "du1" }
        ),
      (err) =>
        err.code === "IBKR_CONTRACT_ACCOUNT_NOT_ELIGIBLE" &&
        err.statusCode === 403 &&
        err.message === "IBKR contract rules report account du1 cannot trade A.US."
    );
    assert.throws(
      () =>
        alignOrderToContractRules(
          { buydySymbol: "A.US", quantity: 1000, limitPrice: 1 },
          { rules: { sizeIncrement: 100, sizeMin: 600 } },
          { maxSharesPerOrder: 500 }
        ),
      (err) =>
        err.code === "IBKR_LOT_SIZE_EXCEEDS_BUDGET" &&
        /Precautionary Size Limit \(500 shares\)/.test(err.message)
    );
    assert.throws(
      () =>
        alignOrderToContractRules(
          { buydySymbol: "A.US", quantity: 50, limitPrice: 1 },
          { rules: { sizeIncrement: 100 } }
        ),
      (err) =>
        err.code === "IBKR_LOT_SIZE_EXCEEDS_BUDGET" &&
        err.message ===
          "IBKR board-lot guard blocked order on A.US: risk-capped quantity (50) is below exchange minimum board lot (100 shares)."
    );
    assert.throws(
      () =>
        alignOrderToContractRules(
          {
            buydySymbol: "A.T",
            quantity: 1,
            limitPrice: 1,
            priceCurrency: "EUR",
          },
          { currency: "JPY", rules: {} }
        ),
      (err) => err.code === "IBKR_CURRENCY_MISMATCH"
    );
    assert.throws(
      () =>
        alignOrderToContractRules(
          {
            buydySymbol: "A.T",
            quantity: 1,
            limitPrice: 1,
            priceCurrency: "USD",
          },
          { currency: "JPY", rules: {} }
        ),
      // The mismatch check runs first, so IBKR_NATIVE_PRICE_REQUIRED is not reached here.
      (err) => err.code === "IBKR_CURRENCY_MISMATCH"
    );
    // CNY vs CNH is a match
    const cn = alignOrderToContractRules(
      {
        buydySymbol: "600000.SHG",
        quantity: 100,
        limitPrice: 10,
        priceCurrency: "CNY",
      },
      { currency: "CNH", rules: {} }
    );
    assert.equal(cn.currency, "CNH");
  });

  it("converts GBX native prices to GBP contracts", () => {
    const out = alignOrderToContractRules(
      {
        buydySymbol: "VOD.LSE",
        quantity: 10,
        nativeLimitPrice: 7000,
        priceCurrency: "GBX",
        nativeFairValue: 14000,
      },
      { currency: "GBP", exchange: "LSE", rules: { increment: 0.01 } }
    );
    assert.equal(out.limitPrice, 70);
    assert.equal(out.fairValue, 140);
  });
});

describe("parseIbkrSnapshotField and reconcile", () => {
  it("parses prefixes", () => {
    assert.deepEqual(parseIbkrSnapshotField(null), {
      price: null,
      halted: false,
    });
    assert.deepEqual(parseIbkrSnapshotField(""), {
      price: null,
      halted: false,
    });
    assert.deepEqual(parseIbkrSnapshotField("C1,234.5"), {
      price: 1234.5,
      halted: false,
    });
    assert.deepEqual(parseIbkrSnapshotField("H10"), {
      price: 10,
      halted: true,
    });
    assert.deepEqual(parseIbkrSnapshotField("-1"), {
      price: null,
      halted: false,
    });
  });

  const aligned = {
    quantity: 10,
    limitPrice: 100,
    stopLossPrice: 90,
    takeProfitPrice: 120,
    fairValue: null,
    singleLegOnly: false,
    currency: "USD",
  };
  const contract = { rules: { increment: 0.01, sizeIncrement: 1 } };

  it("passes through without a snapshot", () => {
    assert.deepEqual(reconcileOrderWithMarketSnapshot(aligned, null), {
      ...aligned,
      snapshotAnchored: false,
      snapshotQuote: null,
    });
    assert.deepEqual(reconcileOrderWithMarketSnapshot(aligned, { 31: "" }, contract), {
      ...aligned,
      snapshotAnchored: false,
      snapshotQuote: { last: null, bid: null, ask: null },
    });
  });

  it("refuses halted, split-like and chase-band quotes", () => {
    assert.throws(
      () => reconcileOrderWithMarketSnapshot(aligned, { 84: "H99" }, contract),
      (err) => err.code === "IBKR_INSTRUMENT_HALTED" && err.statusCode === 409
    );
    assert.throws(
      () => reconcileOrderWithMarketSnapshot(aligned, { 86: "300" }, contract),
      (err) => err.code === "IBKR_QUOTE_SPLIT_MISMATCH"
    );
    assert.throws(
      () =>
        reconcileOrderWithMarketSnapshot(aligned, { 86: "113" }, contract, {
          side: "BUY",
        }),
      (err) =>
        err.code === "IBKR_QUOTE_ABOVE_VALUATION_BAND" &&
        err.message ===
          "IBKR live/delayed ask (113) is +13% above Buydy stored EOD price (100), exceeding valuation chase cap (+12%)."
    );
  });

  it("anchors to the ask, shrinks quantity and rescales legs", () => {
    const out = reconcileOrderWithMarketSnapshot(
      aligned,
      { 86: "110", 84: "109", 31: "109.5" },
      contract,
      {
        side: "BUY",
      }
    );
    assert.deepEqual(out, {
      ...aligned,
      quantity: 9,
      limitPrice: 110,
      stopLossPrice: 99,
      takeProfitPrice: 132,
      snapshotAnchored: true,
      snapshotQuote: { last: 109.5, bid: 109, ask: 110 },
    });
    const sell = reconcileOrderWithMarketSnapshot(aligned, { 84: "95", 86: "96" }, contract, {
      side: "SELL",
    });
    assert.equal(sell.limitPrice, 95);
    assert.equal(sell.quantity, 10);
    assert.throws(
      () =>
        reconcileOrderWithMarketSnapshot(
          { ...aligned, quantity: 1 },
          { 86: "110" },
          {
            rules: { increment: 0.01, sizeIncrement: 1 },
          }
        ),
      (err) =>
        err.code === "IBKR_LOT_SIZE_EXCEEDS_BUDGET" &&
        err.message ===
          "IBKR board-lot guard blocked order after live quote reconciliation (110): adjusted quantity (0) is below minimum board lot (1)."
    );
    const single = reconcileOrderWithMarketSnapshot(
      { ...aligned, singleLegOnly: true },
      { 86: "100" },
      contract
    );
    assert.equal(single.stopLossPrice, null);
    assert.equal(single.takeProfitPrice, null);
  });
});
