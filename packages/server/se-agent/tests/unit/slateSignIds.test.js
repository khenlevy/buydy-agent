import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareShared } from "../../src/journal/slate/compareShared.js";
import { normalizeRow } from "../../src/journal/slate/slateRows.js";
import { STOCK_SIGN_IDS } from "../../src/journal/slate/slateSignIds.js";

const NOW = "2026-12-16T00:00:00.000Z";

/** A research row as wide as prod: ~60 raws plus a sector and industry rank for each. */
function wideStock(symbol, sector, drop = []) {
  const signs = { ValuationDCF_Upside: 1.3, CashROECurrent: 0.05, CfoToNetIncomeCurrent: 1.2 };
  const filler = Array.from({ length: 60 }, (_, i) => `Aaa${String(i).padStart(2, "0")}`);
  for (const id of [...filler, ...STOCK_SIGN_IDS]) {
    if (drop.includes(id)) continue;
    signs[id] = 0.5;
    signs[`sector:${id}`] = 0.5;
    signs[`industry:${id}`] = 0.5;
  }
  return normalizeRow({ symbol, type: "stock", sector, industry: sector, signs }, NOW);
}

describe("stock slate sign ids", () => {
  it("REGRESSION: the cap no longer cuts stored core readings (036570.KO lost DividendYieldCurrent)", () => {
    const row = wideStock("036570.KO", "Communication Services");
    for (const id of ["DividendYieldCurrent", "EBITDAGrowth1Y", "EBITMarginCurrent"]) {
      assert.equal(row.signs[id], 0.5, id);
      assert.equal(row.signs[`sector:${id}`], 0.5, `sector:${id}`);
      assert.equal(row.signs[`industry:${id}`], 0.5, `industry:${id}`);
    }
    assert.equal(row.signs.Aaa00, undefined);
  });

  it("two wide stocks name only a truly missing reading as missing", () => {
    const left = wideStock("036570.KO", "Communication Services");
    const right = wideStock("5UM.F", "Financial Services", ["EBITMarginCurrent"]);
    const gaps = compareShared(left, right).compared.filter((row) =>
      String(row.result).startsWith("missing_")
    );
    assert.deepEqual(
      gaps.map((row) => [row.metricId, row.result]),
      [
        ["EBITMarginCurrent", "missing_other"],
        ["industry:EBITMarginCurrent", "missing_other"],
        ["sector:EBITMarginCurrent", "missing_other"],
      ]
    );
  });

  it("a one-sided reading outside the kept ids is not called missing", () => {
    const left = normalizeRow(
      { symbol: "A.US", type: "stock", sector: "Energy", signs: { ValuationDCF_Upside: 1, Zzz: 3 } },
      NOW
    );
    const right = normalizeRow(
      { symbol: "B.US", type: "stock", sector: "Energy", signs: { ValuationDCF_Upside: 2 } },
      NOW
    );
    const rows = compareShared(left, right).compared;
    assert.equal(rows.some((row) => row.metricId === "Zzz"), false);
  });
});
