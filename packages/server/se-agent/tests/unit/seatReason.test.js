import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { refreshGaps } from "../../src/journal/slate/seatReason.js";

describe("refreshGaps", () => {
  // Prod 2026-12-17: TELIA1.HE still listed gaps against FME.F, which had left the board.
  it("drops gap rows that name a peer no longer on the board", () => {
    const row = {
      symbol: "TELIA1.HE",
      reason: "Won 9–4. Missing here: Return on Equity (TTM).",
      compared: [
        { metric: "P/E", otherSymbol: "FME.F", result: "won", peer: false },
        { metric: "Return on Equity (TTM)", otherSymbol: "FME.F", result: "missing_here" },
      ],
    };
    const out = refreshGaps(row, [row]);
    assert.deepEqual(
      out.compared.map((item) => item.result),
      ["won"]
    );
    assert.equal(out.reason.includes("Missing"), false);
  });

  it("leaves a seat that names no peer as it is", () => {
    const row = {
      symbol: "FLTB.US",
      reason: "Filled an open spot.",
      compared: [{ metric: "1Y return raw", otherSymbol: null, result: "missing_here" }],
    };
    assert.equal(refreshGaps(row, [row]), row);
  });
});
