import assert from "node:assert/strict";
import test from "node:test";
import { maybePollLiveShock, resetLiveShockPollClock } from "../../src/liveShockPoll.js";

const OPEN = new Date("2026-11-18T16:00:00.000Z");
const CLOSED = new Date("2026-11-22T08:00:00.000Z");

function broker() {
  return { readLastPrice: async () => 1 };
}

test("a missing shock route skips without opening product collections", async () => {
  resetLiveShockPollClock();
  let collections = 0;
  const db = {
    collection() {
      collections += 1;
      return {};
    },
  };
  const res = await maybePollLiveShock({
    now: OPEN,
    db,
    broker: broker(),
    positions: [{ symbol: "AAPL.US" }],
    sessionReady: true,
  });
  assert.equal(res.skipped, "disclosure_api_unreachable");
  assert.equal(res.promoted, 0);
  assert.equal(res.cleared, 0);
  assert.equal(collections, 0);
});

test("live shock poll waits five minutes and stays quiet when the tape is closed", async () => {
  resetLiveShockPollClock();
  const closed = await maybePollLiveShock({
    now: CLOSED,
    db: {},
    broker: broker(),
    sessionReady: true,
  });
  assert.equal(closed.skipped, "closed");
  assert.equal(closed.promoted, 0);
  assert.equal(closed.cleared, 0);

  await maybePollLiveShock({
    now: OPEN,
    db: {},
    broker: broker(),
    positions: [],
    sessionReady: true,
  });
  const again = await maybePollLiveShock({
    now: new Date(OPEN.getTime() + 60 * 1000),
    db: {},
    broker: broker(),
    positions: [],
    sessionReady: true,
  });
  assert.equal(again.skipped, "cadence");
});

test("the poll stays not-ready until the session and a price read exist", async () => {
  resetLiveShockPollClock();
  const res = await maybePollLiveShock({
    now: OPEN,
    db: {},
    broker: {},
    sessionReady: true,
  });
  assert.equal(res.skipped, "not-ready");
  assert.equal(res.promoted, 0);
  assert.equal(res.cleared, 0);
});
