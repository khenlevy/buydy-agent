import assert from "node:assert/strict";
import test from "node:test";
import { unbuyableReason } from "../../src/decisions/unbuyable.js";
import { openMarketBuyPlan } from "../../src/decisions/openMarketBuy.js";
import { BUY_QUALITY_CASH_IDS } from "../../src/decisions/buyQualityBar.js";
import { keepBestOpportunities } from "../../src/journal/opportunitySlate.js";

const NOW = "2027-01-04T15:00:00.000Z"; // Monday, New York trades.
const held = (sector, n) =>
  Array.from({ length: n }, (_, i) => ({ symbol: `H${i}.US`, sector, marketValueUsd: 100 }));
const buyBook = {
  sectorHoldings: held("Energy", 3),
  equityUsd: 8000,
  canTradeSymbol: (symbol) => !symbol.endsWith(".BA"),
};

function row(symbol, sector, conviction = 90) {
  return {
    symbol,
    type: "stock",
    sector,
    conviction,
    researchStatus: "QUALIFIED",
    dcfQuality: "HIGH",
    upsidePct: 120,
    cashQuality: { quality: "HIGH" },
    signs: {
      ValuationDCF_Upside: 1.2,
      ...Object.fromEntries(BUY_QUALITY_CASH_IDS.map((id) => [id, 1])),
    },
  };
}

test("a name is unbuyable for its exchange, an unknown sector, or a full sector", () => {
  assert.equal(unbuyableReason({ symbol: "WMT.BA" }, buyBook), "exchange_not_tradable");
  assert.equal(unbuyableReason({ symbol: "RHM.HA", sector: "Other" }, buyBook), "sector_unknown");
  assert.equal(unbuyableReason({ symbol: "PBF.US", sector: "Energy" }, buyBook), "sector_full");
  assert.equal(unbuyableReason({ symbol: "CTSH.US", sector: "Technology" }, buyBook), null);
  assert.equal(unbuyableReason({ symbol: "PBF.US", sector: "Energy" }, {}), null);
  assert.equal(unbuyableReason({ symbol: "XLE.US", sector: "Energy", type: "etf" }, buyBook), null);
});

test("names that cannot be bought give their seats to a weaker name that can", () => {
  const board = [
    row("PBF.US", "Energy", 95),
    row("RHM.HA", "Other", 94),
    row("WMT.BA", "Healthcare", 93),
  ];
  const options = { seats: { stock: 3 } };
  const symbols = (slate) => slate.opportunities.map((item) => item.symbol).sort();

  // Without the book only the unclassified listing goes: the buy check never takes one.
  const before = keepBestOpportunities(board, [], NOW, options);
  assert.deepEqual(symbols(before), ["PBF.US", "WMT.BA"]);

  const incoming = [row("CTSH.US", "Technology", 70)];
  const after = keepBestOpportunities(board, incoming, NOW, { ...options, buyBook });
  assert.deepEqual(symbols(after), ["CTSH.US"]);
  assert.deepEqual(after.dropped.map((item) => item.reason).sort(), [
    "exchange_not_tradable",
    "sector_full",
    "sector_unknown",
  ]);
});

test("a held name does not use up a buy-zone place", () => {
  const rows = [row("PBF.US", "Energy", 95), row("CTSH.US", "Technology", 90)];
  const plan = (heldSymbols) =>
    openMarketBuyPlan(rows, new Date(NOW), { buyZone: 1, heldSymbols }).due.map((x) => x.symbol);
  assert.deepEqual(plan([]), ["PBF.US"]);
  assert.deepEqual(plan(["PBF.US"]), ["CTSH.US"]);
});
