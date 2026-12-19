import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderDataTable } from "../../src/renderDataTable.js";

const columns = [
  { label: "#", className: "rank", html: (_row, index) => String(index + 1) },
  { label: "Symbol", className: "sym", html: (row) => row.symbol },
  {
    label: "Standing",
    className: (row) => (row.sell ? "side-sell" : "side-buy"),
    html: (row) => row.standing,
  },
];

describe("renderDataTable", () => {
  it("renders a header and one row per record", () => {
    const html = renderDataTable({
      columns,
      rows: [{ symbol: "VYMI.US", standing: "even", sell: false }],
    });
    assert.match(html, /<th>#<\/th><th>Symbol<\/th><th>Standing<\/th>/);
    assert.match(html, /<td class="rank">1<\/td>/);
    assert.match(html, /<td class="sym">VYMI\.US<\/td>/);
    assert.match(html, /<td class="side-buy">even<\/td>/);
  });

  it("renders the empty row across every column", () => {
    const html = renderDataTable({ columns, rows: [], empty: "None yet." });
    assert.match(html, /<tr class="empty"><td colspan="3">None yet\.<\/td><\/tr>/);
  });

  it("escapes the header and the empty line", () => {
    const html = renderDataTable({
      columns: [{ label: "A < B", html: () => "x" }],
      rows: [],
      empty: "none & void",
    });
    assert.match(html, /<th>A &lt; B<\/th>/);
    assert.match(html, /none &amp; void/);
  });
});
