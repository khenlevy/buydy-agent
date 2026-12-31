import assert from "node:assert/strict";
import test from "node:test";
import { mergeTraderMemory } from "../../src/journal/agentTraderMemory.js";

test("saved memory keeps every holding of a book larger than 20", () => {
  const openPositions = Array.from({ length: 23 }, (_, i) => ({ symbol: `H${i}.US`, qty: 1 }));
  const saved = mergeTraderMemory({}, { openPositions }, "owner");
  assert.equal(saved.openPositions.length, 23);
});
