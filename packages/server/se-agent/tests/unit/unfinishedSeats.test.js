import assert from "node:assert/strict";
import test from "node:test";
import { provisionalSeatSymbols } from "../../src/journal/opportunitySlate.js";
import { nextFreshSymbol } from "../../src/research/controller/screenCursor.js";

const NOW = new Date("2026-12-31T05:20:00Z"); // Shanghai and Shenzhen trade, the US is closed.
const store = (cooling = {}) => ({
  latestFreshScreen: async () => ({ symbols: ["000933.SHE"] }),
  cooldownMap: async () => new Map(Object.entries(cooling)),
});

test("only stock seats without a verdict count as unfinished", () => {
  assert.deepEqual(
    provisionalSeatSymbols([
      { symbol: "601633.SHG", researchStatus: "DEFERRED" },
      { symbol: "PBF.US", researchStatus: "QUALIFIED" },
      { symbol: "VYMI.US", type: "etf", researchStatus: "OPEN" },
    ]),
    ["601633.SHG"]
  );
});

test("an unfinished seat on an open market is researched before the screen", async () => {
  const provisional = ["PBF.US", "601633.SHG"];
  assert.equal(await nextFreshSymbol(store(), { provisional, now: NOW }), "601633.SHG");
});

test("a cooling, held or closed-market seat leaves the screen order as it was", async () => {
  const cooling = store({ "601633.SHG": "2026-12-31T21:00:00Z" });
  const provisional = ["601633.SHG"];
  assert.equal(await nextFreshSymbol(cooling, { provisional, now: NOW }), "000933.SHE");
  assert.equal(
    await nextFreshSymbol(store(), { provisional, slotExclude: provisional, now: NOW }),
    "000933.SHE"
  );
  assert.equal(await nextFreshSymbol(store(), { provisional: ["PBF.US"], now: NOW }), "000933.SHE");
});
