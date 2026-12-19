import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildHeatmapChildFilterRow,
  extractEtfFilterFieldIds,
  matchesTextContainsField,
  parseEtfHeatmapFiltersParam,
  resolveHeatmapStaticFilterFieldIds,
} from "../../src/etfFilterMatch.js";

describe("etfFilterMatch", () => {
  it("parseEtfHeatmapFiltersParam parses JSON filter array", () => {
    const filters = parseEtfHeatmapFiltersParam(
      '[{"field":"etfDescription","op":"contains","value":"clo"}]',
    );
    assert.equal(filters.length, 1);
    assert.equal(filters[0].field, "etfDescription");
  });

  it("extractEtfFilterFieldIds returns unique field ids", () => {
    const ids = extractEtfFilterFieldIds([
      { field: "etfDescription", op: "contains", value: "clo" },
      { field: "marketCap", op: "gte", value: 1e9 },
      { field: "etfDescription", op: "contains", value: "x" },
    ]);
    assert.deepEqual(ids.sort(), ["etfDescription", "marketCap"]);
  });

  it("resolveHeatmapStaticFilterFieldIds excludes metric columns", () => {
    const ids = resolveHeatmapStaticFilterFieldIds(
      ["etfDescription", "marketCap", "name"],
      ["marketCap", "PriceChange1Y"],
    );
    assert.deepEqual(ids, ["etfDescription"]);
  });

  it("matchesTextContainsField on etfDescription also checks name", () => {
    assert.equal(
      matchesTextContainsField("etfDescription", { name: "AAA CLO ETF" }, "clo"),
      true,
    );
    assert.equal(
      matchesTextContainsField(
        "etfDescription",
        { etfDescription: "income fund", name: "Treasury ETF" },
        "clo",
      ),
      false,
    );
  });

  it("buildHeatmapChildFilterRow merges cells, raw, and labels", () => {
    const row = buildHeatmapChildFilterRow({
      symbol: "JAAA.US",
      name: "Janus Henderson AAA CLO ETF",
      labels: ["clo", "bonds"],
      cells: { etfDescription: "income" },
      raw: { marketCap: 5e9 },
    });
    assert.equal(row.name, "Janus Henderson AAA CLO ETF");
    assert.deepEqual(row.computedLabels, ["clo", "bonds"]);
    assert.equal(row.etfDescription, "income");
    assert.equal(row.marketCap, 5e9);
  });
});
