import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withCloseBenchmarks } from "../../src/decisions/transactions.js";

const closed = (excess) => [
  {
    buydySymbol: "AAA.US",
    benchmarkAttribution: { benchmarks: { global: { returnPct: 2, excessReturnPct: excess } } },
  },
];
const sale = (extra = {}) => ({ symbol: "AAA.US", side: "SELL", status: "filled", ...extra });

describe("withCloseBenchmarks", () => {
  it("writes the market comparison on the newest sale only", () => {
    const rows = [{ ...sale(), side: "BUY" }, sale({ id: "new" }), sale({ id: "old" })];
    const next = withCloseBenchmarks(rows, closed(3));
    assert.equal(next[1].excessReturnPct, 3);
    assert.equal(next[1].benchmarkReturnPct, 2);
    assert.equal(next[0], rows[0]);
    assert.equal(next[2], rows[2]);
  });

  it("returns the same rows when the comparison is unknown or already written", () => {
    const rows = [sale()];
    assert.equal(withCloseBenchmarks(rows, closed(null)), rows);
    const written = [sale({ excessReturnPct: 1 }), sale()];
    assert.equal(withCloseBenchmarks(written, closed(3)), written);
  });

  it("leaves a cancelled sale and other symbols alone", () => {
    const rows = [sale({ status: "cancelled" }), sale({ symbol: "BBB.US" })];
    assert.equal(withCloseBenchmarks(rows, closed(3)), rows);
  });
});
