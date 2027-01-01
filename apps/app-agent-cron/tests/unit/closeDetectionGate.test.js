import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closeBaselineVerifiedAfter,
  closeDetectionGate,
  pricedCloses,
} from "../../src/persist/closedOutcomes.js";

const readable = { skipLiveBrokerSnapshot: false };
const unreadable = { skipLiveBrokerSnapshot: true };
const same = { bookChanged: false };
const switched = { bookChanged: true };

/** One pass: returns the memory the next pass reads, and the gate this pass used. */
function pass(prev, book, marks, positions) {
  const gate = closeDetectionGate({ prev, book, marks });
  const next = {
    positionsVerified: !book.skipLiveBrokerSnapshot && !marks.bookChanged,
    closeBaselineVerified: closeBaselineVerifiedAfter({ prev, book, marks }),
    // An unreadable broker keeps the stored book (brokerBook.bookPositions).
    openPositions: book.skipLiveBrokerSnapshot ? prev.openPositions : positions,
  };
  return { gate, next };
}

test("a sale is still found when the pass before the next good read could not read the broker", () => {
  const held = [
    { symbol: "600909.SHG", avgCost: 1 },
    { symbol: "EQNR.OL", avgCost: 250 },
  ];
  let memory = { positionsVerified: true, openPositions: held };
  memory = pass(memory, unreadable, same, []).next;
  assert.equal(memory.positionsVerified, false);
  assert.equal(memory.closeBaselineVerified, true);
  const afterSale = [{ symbol: "EQNR.OL", avgCost: 250 }];
  const { gate } = pass(memory, readable, same, afterSale);
  assert.deepEqual(gate, { canDetectCloses: true, reason: null });
  const closed = pricedCloses({
    canDetectCloses: gate.canDetectCloses,
    prevPositions: memory.openPositions,
    mappedPositions: afterSale,
    fills: [],
  });
  assert.deepEqual(
    closed.map((row) => row.buydySymbol),
    ["600909.SHG"]
  );
});

test("a broker switch blocks detection until a verified read, even across unreadable passes", () => {
  let memory = { positionsVerified: true, openPositions: [{ symbol: "A.US" }] };
  const first = pass(memory, readable, switched, [{ symbol: "B.US" }]);
  assert.equal(first.gate.reason, "broker_switched");
  memory = first.next;
  assert.equal(memory.closeBaselineVerified, false);
  memory = pass(memory, unreadable, same, []).next;
  const third = pass(memory, readable, same, []);
  assert.deepEqual(third.gate, { canDetectCloses: false, reason: "no_verified_baseline" });
  assert.equal(third.next.closeBaselineVerified, true);
  assert.equal(pass(third.next, readable, same, []).gate.canDetectCloses, true);
});

test("memory written before the baseline flag falls back to positionsVerified", () => {
  assert.equal(
    closeDetectionGate({ prev: { positionsVerified: true }, book: readable, marks: same })
      .canDetectCloses,
    true
  );
  assert.equal(
    closeDetectionGate({ prev: { positionsVerified: false }, book: readable, marks: same }).reason,
    "no_verified_baseline"
  );
  assert.equal(
    closeDetectionGate({ prev: {}, book: unreadable, marks: same }).reason,
    "broker_unreadable"
  );
});
