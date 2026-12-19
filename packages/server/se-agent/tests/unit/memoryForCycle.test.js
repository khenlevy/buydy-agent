import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readinessSymbol } from "../../src/decisions/readinessAfterClose.js";
import { memoryForCycle, mergeTraderMemory } from "../../src/journal/agentTraderMemory.js";
import { focusForClosedCase } from "../../src/research/catalogNeed.js";
import { scaleAtNight } from "../../src/llm/nightCapacity.js";

describe("cycle memory", () => {
  it("reads a readiness symbol once", () => {
    assert.equal(readinessSymbol("READINESS HAL.AS. Read the account."), "HAL.AS");
    assert.equal(readinessSymbol("Screen an open market."), null);
  });

  it("clears an occupied readiness focus and uses the book", () => {
    const view = memoryForCycle(
      {
        nextFocus: "READINESS HAL.AS. Read the account.",
        opportunities: [{ symbol: "HAL.AS" }, { symbol: "AAA.US" }],
        halt: { active: true, reason: "max_positions", until: null },
        openPositions: [{ symbol: "OLD.US", qty: 1 }],
      },
      {
        positions: [{ symbol: "BFL.AU", qty: 498 }],
        openOrders: [{ symbol: "MTS.AU", side: "BUY" }],
      },
      ["HAL.AS"],
      { liveSlotRoom: true }
    );
    assert.equal(view.readinessSymbol, null);
    assert.equal(view.nextFocus, "");
    assert.equal(view.haltActive, false);
    assert.deepEqual(
      view.opportunities.map((row) => row.symbol),
      ["AAA.US"]
    );
    assert.equal(view.memory.openPositions[0].symbol, "BFL.AU");
    assert.equal(view.memory.openOrders[0].symbol, "MTS.AU");
    assert.equal(view.memory.halt.reason, "none");
  });

  it("stores a deferred need and clears it when the ledger accepts the topic", () => {
    const closed = focusForClosedCase(
      {
        status: "DEFERRED",
        symbol: "AAA.US",
        need: { topic: "cash_conversion", fact: "cash conversion is absent" },
      },
      null
    );
    assert.equal(closed.nextFocus, "NEED [cash_conversion]: cash conversion is absent");
    const view = memoryForCycle(
      {
        nextFocus: closed.nextFocus,
        pendingCatalogNeed: closed.pendingCatalogNeed,
      },
      {},
      [],
      { acceptedTopics: ["cash_conversion"] }
    );
    assert.equal(view.nextFocus, "");
    assert.equal(view.memory.pendingCatalogNeed, null);
  });

  it("clears a catalog need once the symbol is held", () => {
    const view = memoryForCycle(
      {
        nextFocus: "NEED [cash_conversion]: cash conversion is absent",
        pendingCatalogNeed: {
          topic: "cash_conversion",
          fact: "cash conversion is absent",
          symbol: "AAA.US",
        },
      },
      {},
      ["AAA.US"]
    );
    assert.equal(view.nextFocus, "");
    assert.equal(view.memory.pendingCatalogNeed, null);
  });

  it("clips nextFocus at the night-scaled cap", () => {
    const merged = mergeTraderMemory(
      {},
      { nextFocus: `NEED [cash_conversion]: ${"x".repeat(500)}` },
      "local-owner"
    );
    assert.ok(merged.nextFocus.length <= scaleAtNight(308));
    assert.ok(merged.nextFocus.startsWith("NEED [cash_conversion]:"));
  });
});
