import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  acceptLiveBook,
  bookWithOccupied,
  mapBrokerBook,
  mapBrokerPosition,
  occupiedSymbols,
} from "../../src/traderBook.js";

describe("trader book", () => {
  it("maps a position and an order once", () => {
    const mapped = mapBrokerBook(
      [{ symbol: "HAL.AS", quantity: 265, avgCostPrice: Number.NaN, avgPrice: 188.2 }],
      [{ symbol: "MTS.AU", side: "BUY", quantity: 10, limitPrice: 4.5, status: "PreSubmitted" }]
    );
    assert.deepEqual(mapped.positions, [{ symbol: "HAL.AS", qty: 265, avg: 188.2 }]);
    assert.deepEqual(mapped.orders, [
      { symbol: "MTS.AU", side: "BUY", qty: 10, limit: 4.5, status: "PreSubmitted" },
    ]);
    assert.deepEqual(mapped.heldSymbols, ["HAL.AS"]);
    assert.deepEqual(mapped.workingSymbols, ["MTS.AU"]);
  });

  it("keeps the saved book when a live read is empty and equity is missing", () => {
    assert.equal(acceptLiveBook({ positions: [], equityUsd: null, storedPositionCount: 4 }), false);
    assert.equal(
      acceptLiveBook({ positions: [], equityUsd: 1_000_000, storedPositionCount: 4 }),
      true
    );
    assert.equal(acceptLiveBook({ positions: [], equityUsd: null, storedPositionCount: 0 }), true);
    assert.equal(
      acceptLiveBook({
        positions: [{ symbol: "BFL.AU", quantity: 1 }],
        equityUsd: null,
        storedPositionCount: 4,
      }),
      true
    );
  });

  it("drops an occupied candidate and clears that readiness on every write", () => {
    const occupied = occupiedSymbols(["HAL.AS"], ["MTS.AU"]);
    const next = bookWithOccupied(
      {
        positions: [{ symbol: "OLD.US", qty: 1 }],
        orders: [],
        candidates: [
          { symbol: "HAL.AS", score: 9 },
          { symbol: "AAA.US", score: 1 },
        ],
        readiness: { symbol: "MTS.AU" },
        sales: [{ symbol: "X" }],
      },
      {
        positions: [{ symbol: "HAL.AS", qty: 265 }],
        orders: [{ symbol: "MTS.AU", side: "BUY", qty: 10 }],
        candidates: [
          { symbol: "MTS.AU", score: 4 },
          { symbol: "ZZZ.US", score: 2 },
          { symbol: "AAA.US", score: 8 },
        ],
        occupied,
        limit: 3,
      }
    );
    assert.deepEqual(next.candidates, [
      { symbol: "AAA.US", score: 8 },
      { symbol: "ZZZ.US", score: 2 },
    ]);
    assert.equal(next.readiness, null);
    assert.equal(next.sales.length, 1);
    assert.equal(next.positions[0].symbol, "HAL.AS");
  });
});

it("a held position that only changed name is not a close", async () => {
  const { pricedCloses } = await import("../../src/persist/closedOutcomes.js");
  const prevPositions = [
    { symbol: "RYA", qty: 12, avg: 18 },
    { symbol: "TKA.VI", conid: 777, qty: 40, avg: 9 },
    { symbol: "AAA.US", qty: 5, avg: 10 },
  ];
  const mappedPositions = [
    { symbol: "RYA.IR", qty: 12, avg: 18 },
    { symbol: "TKA1.VI", conid: 777, qty: 40, avg: 9 },
    { symbol: "AAA.US", qty: 5, avg: 10 },
  ];
  assert.deepEqual(
    pricedCloses({ canDetectCloses: true, prevPositions, mappedPositions, fills: [] }),
    []
  );
});

it("a holding really gone is still a close", async () => {
  const { pricedCloses } = await import("../../src/persist/closedOutcomes.js");
  const closed = pricedCloses({
    canDetectCloses: true,
    prevPositions: [
      { symbol: "RYA", qty: 12 },
      { symbol: "AAA.US", qty: 5 },
    ],
    mappedPositions: [{ symbol: "AAA.US", qty: 5 }],
    fills: [],
  });
  assert.deepEqual(
    closed.map((row) => row.buydySymbol),
    ["RYA"]
  );
});

it("the book keeps the IBKR contract id", () => {
  assert.equal(mapBrokerPosition({ symbol: "TKA.VI", conid: "777", quantity: 3 }).conid, 777);
});
