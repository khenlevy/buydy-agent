import assert from "node:assert/strict";
import test from "node:test";
import {
  SHOCK_MARK_TTL_MS,
  applyLiveShockMarks,
  maybePollLiveShock,
  resetLiveShockPollClock,
} from "../../src/liveShockPoll.js";

const OPEN = new Date("2026-11-18T16:00:00.000Z");
const CLOSED = new Date("2026-11-22T08:00:00.000Z");

function watchRow(symbol, extra = {}) {
  return {
    symbol,
    isin: `ISIN-${symbol}`,
    currency: "USD",
    fairValue: 140,
    storedUpside: 0.4,
    quality: "HIGH",
    cashRoe: 0.2,
    cfoToNetIncome: 1.1,
    fcfConversion: 0.9,
    atr14: 3,
    ...extra,
  };
}

function market(rows, { filings = 1, calls = [] } = {}) {
  return {
    async readShockWatch(exchanges) {
      calls.push(["watch", exchanges]);
      return rows;
    },
    async getCompanyDisclosures(filter) {
      calls.push(["filings", filter]);
      return { items: [], publishedAfterCount: filings };
    },
  };
}

function broker(prices, identities = []) {
  return {
    async resolveInstrumentConid(symbol, identity) {
      identities.push([symbol, identity]);
      return { conid: symbol };
    },
    async readLastPrice(conid) {
      if (prices[conid] instanceof Error) throw prices[conid];
      return prices[conid] ?? null;
    },
  };
}

const INDEX = [
  {
    symbol: "AAA.US",
    assetType: "STOCK",
    buyBarEligible: false,
    pendingChecks: ["sector:x"],
  },
  { symbol: "BBB.US", assetType: "STOCK", buyBarEligible: true },
];

test("a quality name that crashes is promoted from the API watchlist and the broker's own price", async () => {
  resetLiveShockPollClock();
  const calls = [];
  const identities = [];
  const res = await maybePollLiveShock({
    now: OPEN,
    market: market([watchRow("AAA.US"), watchRow("BBB.US")], { calls }),
    // prevClose 100, ATR 3: 90 is a -3.3 ATR day with 56% live upside. 99 is a quiet day.
    broker: broker({ "AAA.US": 90, "BBB.US": 99 }, identities),
    sessionReady: true,
  });
  assert.equal(res.promoted, 1);
  assert.equal(res.checked, 2);
  assert.ok(calls[0][1].includes("US"), "asks for the open venues");
  assert.deepEqual(identities[0], ["AAA.US", { isin: "ISIN-AAA.US", currency: "USD" }]);
  const filings = calls.find(([kind]) => kind === "filings")[1];
  assert.equal(filings.symbol, "AAA.US");
  assert.equal(filings.publishedAfter, "2026-11-17T16:00:00.000Z");

  const docs = applyLiveShockMarks(INDEX, OPEN);
  assert.equal(docs[0].priorityOverride, 1);
  assert.equal(docs[0].buyBarEligible, true);
  assert.equal(docs[0].extremeDailyShock, true);
  assert.equal(docs[0].disclosuresLast24h, 1);
  assert.equal(docs[1], INDEX[1], "an unshocked row is left as loaded");
  assert.equal(INDEX[0].priorityOverride, undefined, "the loaded index is not mutated");
});

test("a recovered price clears the mark, and an old mark expires", async () => {
  resetLiveShockPollClock();
  await maybePollLiveShock({
    now: OPEN,
    market: market([watchRow("AAA.US")]),
    broker: broker({ "AAA.US": 90 }),
    sessionReady: true,
  });
  const later = new Date(OPEN.getTime() + 6 * 60 * 1000);
  const res = await maybePollLiveShock({
    now: later,
    market: market([watchRow("AAA.US")]),
    broker: broker({ "AAA.US": 101 }),
    sessionReady: true,
  });
  assert.equal(res.cleared, 1);
  assert.equal(applyLiveShockMarks(INDEX, later)[0].priorityOverride, undefined);

  resetLiveShockPollClock();
  await maybePollLiveShock({
    now: OPEN,
    market: market([watchRow("AAA.US")]),
    broker: broker({ "AAA.US": 90 }),
    sessionReady: true,
  });
  const stale = new Date(OPEN.getTime() + SHOCK_MARK_TTL_MS + 1);
  assert.equal(applyLiveShockMarks(INDEX, stale)[0].priorityOverride, undefined);
});

test("a failed quote is counted and the scan goes on", async () => {
  resetLiveShockPollClock();
  const res = await maybePollLiveShock({
    now: OPEN,
    market: market([watchRow("AAA.US"), watchRow("BBB.US")]),
    broker: broker({ "AAA.US": new Error("no market data"), "BBB.US": 90 }),
    sessionReady: true,
  });
  assert.equal(res.quoteFailures, 1);
  assert.equal(res.promoted, 1);
});

test("an API failure throws to the caller, which logs it", async () => {
  resetLiveShockPollClock();
  await assert.rejects(
    maybePollLiveShock({
      now: OPEN,
      market: {
        readShockWatch: async () => {
          throw Object.assign(new Error("api down"), {
            reason: "api_unavailable",
          });
        },
      },
      broker: broker({}),
      sessionReady: true,
    }),
    /api down/
  );
});

test("live shock poll waits five minutes and stays quiet when the tape is closed", async () => {
  resetLiveShockPollClock();
  const closed = await maybePollLiveShock({
    now: CLOSED,
    market: market([]),
    broker: broker({}),
    sessionReady: true,
  });
  assert.equal(closed.skipped, "closed");
  await maybePollLiveShock({
    now: OPEN,
    market: market([]),
    broker: broker({}),
    sessionReady: true,
  });
  const again = await maybePollLiveShock({
    now: new Date(OPEN.getTime() + 60 * 1000),
    market: market([]),
    broker: broker({}),
    sessionReady: true,
  });
  assert.equal(again.skipped, "cadence");
});

test("the poll stays not-ready until the session, the API and a price read exist", async () => {
  resetLiveShockPollClock();
  for (const input of [
    { market: market([]), broker: {}, sessionReady: true },
    { market: {}, broker: broker({}), sessionReady: true },
    { market: market([]), broker: broker({}), sessionReady: false },
  ]) {
    const res = await maybePollLiveShock({ now: OPEN, ...input });
    assert.equal(res.skipped, "not-ready");
    assert.equal(res.promoted, 0);
  }
});
