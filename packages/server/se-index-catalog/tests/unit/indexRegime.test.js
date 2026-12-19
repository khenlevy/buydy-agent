import assert from "node:assert/strict";
import test from "node:test";
import { headlineIndexForExchange, indexRegimeLine } from "../../src/indexRegime.js";

test("indexRegimeLine names a stored 6M or 1Y low and stays quiet without a snapshot", () => {
  assert.equal(indexRegimeLine(null), "INDEX_REGIME: not loaded");
  assert.equal(
    indexRegimeLine({ symbol: "GSPC.INDX", touched: "12m" }),
    "INDEX_REGIME: GSPC.INDX is at a stored 1Y low."
  );
  assert.equal(
    indexRegimeLine({ symbol: "GSPC.INDX", nearLows: ["6m"] }),
    "INDEX_REGIME: GSPC.INDX is at a stored 6M low."
  );
  assert.equal(
    indexRegimeLine({ symbol: "GSPC.INDX", touched: "1m" }),
    "INDEX_REGIME: GSPC.INDX has no stored 6M or 1Y low."
  );
  assert.equal(headlineIndexForExchange("US")?.symbol, "GSPC.INDX");
});
