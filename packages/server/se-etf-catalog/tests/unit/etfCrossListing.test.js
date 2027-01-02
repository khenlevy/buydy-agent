import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dropCrossListedEtfRows, parseUsEtfCatalogRow } from "../../src/parseUsEtfRows.js";

const row = (code, exchange, isin = null) =>
  parseUsEtfCatalogRow({ Code: code, Type: "ETF", Currency: "CAD", Isin: isin }, exchange);

describe("dropCrossListedEtfRows", () => {
  it("keeps a fund listed on Toronto and NEO once, from Toronto", () => {
    const seen = new Map();
    const to = dropCrossListedEtfRows(
      [row("CCCX-B", "TO", "CA1719312078"), row("XEQT", "TO")],
      seen
    );
    assert.deepEqual(to.dropped, []);
    const neo = dropCrossListedEtfRows(
      [row("CCCX-B", "NEO", "CA1719312078"), row("XEQT", "NEO"), row("ZSP", "NEO")],
      seen
    );
    assert.deepEqual(neo.dropped, ["CCCX-B.NEO", "XEQT.NEO"]);
    assert.deepEqual(
      neo.kept.map((r) => r.symbol),
      ["ZSP.NEO"]
    );
  });

  it("keeps both rows when their ISINs say they are different funds", () => {
    const seen = new Map();
    dropCrossListedEtfRows([row("NSAV", "TO", "CA0000000001")], seen);
    const neo = dropCrossListedEtfRows([row("NSAV", "NEO", "CA0000000002")], seen);
    assert.deepEqual(neo.dropped, []);
  });
});
