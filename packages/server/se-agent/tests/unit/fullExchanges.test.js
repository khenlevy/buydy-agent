import assert from "node:assert/strict";
import test from "node:test";
import { publishFullExchanges } from "../../src/agentLoop/openMarketBuys.js";
import { nextFreshSymbol } from "../../src/research/controller/screenCursor.js";

const NOW = new Date("2026-12-31T05:20:00Z"); // Shanghai and Shenzhen trade.
const store = {
  latestFreshScreen: async () => ({ symbols: ["000933.SHE", "600028.SHG"] }),
  cooldownMap: async () => new Map(),
};

test("an exchange counts as full only at its daily buy limit", () => {
  const buys = [
    { symbol: "001914.SHE", exchange: "SHE" },
    { symbol: "002701.SHE", exchange: "SHE" },
    { symbol: "600028.SHG", exchange: "SHG" },
  ];
  const run = { opts: {}, market: { dayState: { buys } }, pass: {}, researchSession: {} };
  publishFullExchanges(run);
  assert.deepEqual(run.pass.fullExchanges, ["SHE"]);
  assert.deepEqual(run.researchSession.fullExchanges, ["SHE"]);
});

test("research moves to an exchange that can still buy", async () => {
  assert.equal(
    await nextFreshSymbol(store, { fullExchanges: ["SHE"], now: NOW }),
    "600028.SHG"
  );
  assert.equal(
    await nextFreshSymbol(store, {
      provisional: ["002120.SHE"],
      fullExchanges: ["SHE", "SHG"],
      now: NOW,
    }),
    null
  );
});
