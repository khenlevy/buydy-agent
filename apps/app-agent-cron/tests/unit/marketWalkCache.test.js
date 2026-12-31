import assert from "node:assert/strict";
import test from "node:test";
import { createMarketWalkCache } from "../../src/cycle/marketWalkCache.js";

function walkWith(results) {
  let calls = 0;
  const read = createMarketWalkCache(async () => results[Math.min(calls++, results.length - 1)]);
  return {
    at: (iso, avoidSymbols) => read({}, { now: new Date(iso), avoidSymbols }),
    calls: () => calls,
  };
}

test("the next cycles reuse the market walk for up to 30 minutes", async () => {
  const walk = walkWith([[{ symbol: "AAPL.US" }]]);
  await walk.at("2026-12-16T16:15:00Z");
  await walk.at("2026-12-16T16:40:00Z");
  assert.equal(walk.calls(), 1);
  await walk.at("2026-12-16T16:46:00Z");
  assert.equal(walk.calls(), 2);
});

test("a market opening, a new avoid list, or an empty walk reads the market again", async () => {
  const opened = walkWith([[{ symbol: "SAP.XETRA" }]]);
  await opened.at("2026-12-16T14:25:00Z");
  await opened.at("2026-12-16T14:32:00Z"); // New York opened at 14:30Z
  assert.equal(opened.calls(), 2);
  await opened.at("2026-12-16T14:33:00Z", ["SAP.XETRA"]);
  assert.equal(opened.calls(), 3);
  const empty = walkWith([[]]);
  await empty.at("2026-12-16T16:15:00Z");
  await empty.at("2026-12-16T16:16:00Z");
  assert.equal(empty.calls(), 2);
});
