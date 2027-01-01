import assert from "node:assert/strict";
import test from "node:test";
import { createOrderOps } from "../../src/adapter/orderOps.js";
import { limitMatchesLiveQuote } from "../../src/safety/marketSnapshot.js";
import { classifyIbkrOrderReply } from "../../src/safety/orderReplyClassifier.js";
import { createIbkrOrderSubmissionGuard } from "../../src/safety/orderSubmissionGuard.js";

// TPX-B.TO on 2026-12-31: last 52, ask 52, limit 52.26, and IBKR still answered o163.
const quote = (availability, over = {}) => ({
  6509: availability,
  31: "52",
  84: "51.75",
  86: "52",
  ...over,
});
const o163 = [
  { id: "r1", messageIds: ["o163"], message: ["exceeds the Percentage constraint of 3%"] },
];
const placed = [{ order_id: "42", order_status: "Submitted" }];

function setup(freshRow, replies) {
  const sent = [];
  const snapshots = [];
  const responses = [...replies];
  const noop = async () => {};
  const ops = createOrderOps({
    accountId: "DU1",
    tradingMode: "paper",
    circuit: { assertRequestAllowed: () => {} },
    pacer: { runExclusive: (run) => run((_path, _method, send) => send()) },
    orderGuard: createIbkrOrderSubmissionGuard(),
    http: {
      executeRawHttp: async (path, init) => {
        sent.push({ path, body: JSON.parse(init.body) });
        return responses.shift();
      },
    },
    primer: { ensurePortfolioAccountsPrimed: noop, ensureIserverAccountsPrimed: noop },
    marketData: {
      fetchContractInfo: async () => null,
      warmMarketSnapshot: async (_conid, options = {}) => {
        snapshots.push(options.fresh === true);
        return options.fresh ? freshRow : quote("RB");
      },
    },
    fx: { set: () => {} },
    conidToUsdPrice: new Map(),
    rememberConidSymbol: () => {},
    readCache: { invalidateAll: () => {} },
    usingCustomFetch: true,
    autoConfirmOrderWarnings: true,
    logger: { business: () => {} },
  });
  const order = (side = "BUY") => ({
    buydySymbol: "TPX-B.TO",
    conid: 33189477,
    side,
    quantity: 10,
    limitPrice: 52,
    priceValidatedByBuydy: true,
  });
  return { ops, sent, snapshots, order };
}

const refused = { code: "IBKR_ORDER_WARNING_REFUSED" };
const replyPaths = (sent) => sent.filter((call) => call.path.startsWith("/iserver/reply/"));

test("o163 on a buy: one retry at a fresh quote, which goes through when IBKR stays quiet", async () => {
  const { ops, sent, snapshots, order } = setup(quote("RB"), [o163, placed]);
  const receipt = await ops.placeOrder({}, order());
  assert.equal(receipt.orderId, "42");
  assert.deepEqual(snapshots, [false, true]);
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0].body.orders[0].cOID, sent[1].body.orders[0].cOID);
  assert.equal(replyPaths(sent).length, 0);
});

test("a second o163 is accepted only within 1% of IBKR's real-time price", async () => {
  const { ops, sent, order } = setup(quote("RB"), [o163, o163, placed]);
  const receipt = await ops.placeOrder({}, order());
  assert.equal(receipt.orderId, "42");
  assert.equal(replyPaths(sent).length, 1);
});

test("without a matching real-time quote nothing more is sent", async () => {
  const rows = [null, quote("DPB"), quote("ZB"), quote(undefined), quote("RB", { 31: "50" })];
  for (const row of rows) {
    const { ops, sent, order } = setup(row, [o163, placed]);
    await assert.rejects(() => ops.placeOrder({}, order()), refused);
    assert.equal(sent.length, 1);
  }
});

test("a sell stopped by o163 is not sent again", async () => {
  const { ops, sent, order } = setup(quote("RB"), [o163, placed]);
  await assert.rejects(() => ops.placeOrder({}, order("SELL")), refused);
  assert.equal(sent.length, 1);
});

test("another warning beside o163 is still refused", () => {
  const options = { limitMatchesLiveQuote: true, priceValidatedByBuydy: true };
  const verdict = (ids) => classifyIbkrOrderReply({ messageIds: ids, message: ["x"] }, options);
  assert.equal(verdict(["o163"]).confirmAllowed, true);
  assert.equal(verdict(["o163", "o451"]).confirmAllowed, false);
  assert.equal(verdict(["o451"]).confirmAllowed, false);
  assert.equal(classifyIbkrOrderReply({ messageIds: ["o163"] }).confirmAllowed, false);
});

test("the 1% check needs real-time prices and no halt", () => {
  assert.equal(limitMatchesLiveQuote(52.26, quote("RB")), true);
  assert.equal(limitMatchesLiveQuote(52.6, quote("RB")), false);
  assert.equal(limitMatchesLiveQuote(52.26, quote("DPB")), false);
  assert.equal(limitMatchesLiveQuote(52.26, quote("RB", { 31: "H52" })), false);
  assert.equal(limitMatchesLiveQuote(52.26, { 6509: "RB" }), false);
});
