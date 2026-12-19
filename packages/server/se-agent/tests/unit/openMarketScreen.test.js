import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fetchOpenMarketBuyRows,
  fetchPreopenShortlist,
  groupPreopenShortlist,
  normalizeOpenMarketBuyDayState,
  recordOpenMarketBuyDay,
  selectOpenMarketBuysDue,
} from "../../src/decisions/screenOpenMarketBuys.js";
import { openMarketBuyPlan } from "../../src/decisions/openMarketBuy.js";
import { buyInputGaps, resolveBuyDecisionInputs } from "../../src/decisions/buyDecisionInputs.js";

// Tuesday 11:00 New York: US and LSE are open, Oslo has closed.
const NOW = new Date("2026-10-20T15:00:00.000Z");

function heat(symbol, upside, extra = {}) {
  return {
    symbol,
    dcfQuality: "HIGH",
    raw: {
      ValuationDCF_Upside: upside,
      CashROECurrent: 0.2,
      CfoToNetIncomeCurrent: 1.1,
      FCFConversionCurrent: 0.8,
    },
    ...extra,
  };
}

describe("open-market buy day state", () => {
  it("resets on a new Chicago day and records each symbol once", () => {
    const stale = normalizeOpenMarketBuyDayState(
      { day: "2020-01-01", buys: [{ symbol: "A.US", exchange: "US" }] },
      NOW
    );
    assert.deepEqual(stale, { day: "2026-10-20", buys: [] });
    const once = recordOpenMarketBuyDay(stale, { symbol: "a.us", exchange: "us", at: "t1" }, NOW);
    const twice = recordOpenMarketBuyDay(once, { symbol: "A.US", exchange: "US" }, NOW);
    assert.deepEqual(twice, {
      day: "2026-10-20",
      buys: [{ symbol: "A.US", exchange: "US", at: "t1" }],
    });
  });

  it("selects one name per exchange, skips bought exchanges, and honours the cap", () => {
    // LSE closes before US; OL is already shut so it has no close rank and sorts last.
    const due = [
      { symbol: "EQNR.OL" },
      { symbol: "A.US" },
      { symbol: "B.US" },
      { symbol: "V.LSE" },
    ];
    const picked = selectOpenMarketBuysDue(due, { day: "2026-10-20", buys: [] }, { now: NOW });
    assert.deepEqual(
      picked.map((row) => [row.symbol, row.exchange]),
      [
        ["V.LSE", "LSE"],
        ["A.US", "US"],
        ["EQNR.OL", "OL"],
      ]
    );
    const bought = {
      day: "2026-10-20",
      buys: [{ symbol: "Z.US", exchange: "US" }],
    };
    assert.deepEqual(
      selectOpenMarketBuysDue(due, bought, { now: NOW }).map((row) => row.symbol),
      ["V.LSE", "EQNR.OL"]
    );
    assert.deepEqual(selectOpenMarketBuysDue(due, bought, { now: NOW, maxPerDay: 1 }), []);
  });
});

describe("open-market screen fetch", () => {
  it("pages the heatmap, drops OTC and avoided names, and puts bar-clearing rows first", async () => {
    const pages = [
      {
        companies: [heat("WIDE.US", 0.3), heat("AAA.US", 0.9), heat("ABCDF.US", 0.9)],
        pagination: { hasMore: true },
      },
      {
        companies: [heat("AAA.US", 0.9), heat("SKIP.US", 0.9), heat("LOW.US", 0.1)],
        pagination: { hasMore: false },
      },
    ];
    const offsets = [];
    const provider = {
      screenStocksHeatmap: async (args) => {
        offsets.push(args.offset);
        return pages[offsets.length - 1];
      },
    };
    const rows = await fetchOpenMarketBuyRows(provider, {
      now: NOW,
      avoidSymbols: ["skip.us"],
      perExchangeCap: 5,
      maxPages: 2,
    });
    assert.deepEqual(offsets, [0, 3]);
    assert.deepEqual(
      rows.map((row) => row.symbol),
      ["AAA.US", "WIDE.US"]
    );
    const capped = await fetchOpenMarketBuyRows(
      {
        screenStocksHeatmap: async () => ({
          companies: [heat("WIDE.US", 0.3), heat("AAA.US", 0.9)],
        }),
      },
      { now: NOW, perExchangeCap: 1 }
    );
    assert.deepEqual(
      capped.map((row) => row.symbol),
      ["AAA.US"]
    );
  });

  it("drops a duplicate listing of a multi-listed company and keeps its main listing", async () => {
    const secondary = {
      isPrimary: false,
      primarySymbol: "SHEL.LSE",
      listings: ["SHEL.LSE", "SHEL.US"],
    };
    const rows = await fetchOpenMarketBuyRows(
      {
        screenStocksHeatmap: async () => ({
          companies: [
            heat("SHEL.US", 0.9, { listingRole: secondary }),
            heat("AAA.US", 0.8, { listingRole: { isPrimary: true, primarySymbol: "AAA.US" } }),
            heat("BBB.US", 0.7),
          ],
        }),
      },
      { now: NOW, perExchangeCap: 5 }
    );
    assert.deepEqual(
      rows.map((row) => row.symbol),
      ["AAA.US", "BBB.US"]
    );
  });

  it("walks up to the page cap and proposes nothing when the cap cuts the pool short", async () => {
    const offsets = [];
    const rows = await fetchOpenMarketBuyRows(
      {
        screenStocksHeatmap: async (args) => {
          offsets.push(args.offset);
          return {
            companies: [heat(`A${offsets.length}.US`, 0.9)],
            pagination: { hasMore: true },
          };
        },
      },
      { now: NOW }
    );
    assert.equal(offsets.length, 10);
    assert.deepEqual(rows, []);
  });

  it("builds a strict preopen shortlist per market and skips a failing market", async () => {
    const provider = {
      screenStocksHeatmap: async ({ countryIsos }) => {
        if (countryIsos[0] === "NO") throw new Error("down");
        return {
          companies: [heat("SMALL.US", 0.6), heat("BIG.US", 1.5, { opportunityScore: 2 })],
        };
      },
    };
    const opensAt = new Date("2026-10-21T13:30:00.000Z");
    const rows = await fetchPreopenShortlist(provider, {
      now: NOW,
      markets: [{ exchange: "OL" }, { exchange: "US", opensAt }],
    });
    assert.deepEqual(
      rows.map((row) => [row.symbol, row.exchange, row.preset, row.opensAt]),
      [["BIG.US", "US", true, opensAt.toISOString()]]
    );
    assert.deepEqual(groupPreopenShortlist(rows, NOW), [
      {
        exchange: "US",
        opensAt: opensAt.toISOString(),
        symbols: ["BIG.US"],
        rows,
      },
    ]);
  });

  it("maps TSE and SGX catalog codes to JP/SG, pages full country pools, and flags missing ATR", async () => {
    const seenCalls = [];
    const provider = {
      screenStocksHeatmap: async ({ countryIsos, limit, offset }) => {
        seenCalls.push({ country: countryIsos[0], limit, offset });
        if (countryIsos[0] === "JP") {
          return offset === 0
            ? {
                companies: [heat("1301.T", 1.2, { opportunityScore: 1 })],
                pagination: { hasMore: true },
              }
            : {
                companies: [
                  heat("7203.T", 1.8, {
                    percentiles: {
                      ValuationDCF_Upside: 99,
                      CashROECurrent: 95,
                      CfoToNetIncomeCurrent: 95,
                      FCFConversionCurrent: 95,
                    },
                  }),
                ],
                pagination: { hasMore: false },
              };
        }
        if (countryIsos[0] === "SG") {
          return {
            companies: [heat("D05.SG", 1.4, { opportunityScore: 3 })],
            pagination: { hasMore: false },
          };
        }
        return { companies: [] };
      },
    };
    const opensAt = new Date("2026-12-14T00:00:00.000Z");
    const rows = await fetchPreopenShortlist(provider, {
      now: NOW,
      markets: [
        { exchange: "TSE", opensAt },
        { exchange: "SGX", opensAt },
      ],
    });
    assert.equal(seenCalls[0].limit, 4000);
    assert.deepEqual(
      rows.map((r) => [r.symbol, r.exchange]),
      [
        ["7203.T", "TSE"],
        ["1301.T", "TSE"],
        ["D05.SG", "SGX"],
      ]
    );
    const listingOnly = resolveBuyDecisionInputs({
      company: { isin: null },
      listing: { isin: "US78454L1008", cap: 2_000_000_000 },
      metrics: { AverageDailyDollarVolume20Usd: 5_000_000 },
      technicals: { atr14: 1.2 },
    });
    assert.equal(listingOnly.isin, "US78454L1008");
    assert.equal(listingOnly.isinSource, "listing.isin");
    assert.deepEqual(buyInputGaps(listingOnly), []);
    const fundamentalsWin = resolveBuyDecisionInputs({
      company: { isin: "US0378331005" },
      listing: { isin: "US78454L1008", cap: 2_000_000_000 },
      technicals: { atr14: 1.2 },
    });
    assert.equal(fundamentalsWin.isin, "US0378331005");
    assert.equal(fundamentalsWin.isinSource, "company.isin");

    const noAtr = resolveBuyDecisionInputs({
      company: { isin: "JP3633400001" },
      listing: { cap: 2_000_000_000 },
      technicals: { atr14: null },
    });
    assert.ok(buyInputGaps(noAtr).includes("missing_atr"));
    const withAtr = resolveBuyDecisionInputs({
      company: { isin: "JP3633400001" },
      listing: { cap: 2_000_000_000 },
      metrics: { AverageDailyDollarVolume20Usd: 5_000_000 },
      technicals: { atr14: 45.2 },
    });
    assert.deepEqual(buyInputGaps(withAtr), []);
  });

  it("keeps seated board rows and non-focus open markets during an opening preset pause", () => {
    const seatedBoardUs = {
      symbol: "SEATED.US",
      type: "stock",
      dcfQuality: "HIGH",
      upsidePct: 1.5,
      signs: {
        ValuationDCF_Upside: 1.5,
        CashROECurrent: 0.25,
        CfoToNetIncomeCurrent: 1.4,
        FCFConversionCurrent: 1.1,
      },
      cashQuality: { quality: "HIGH" },
      score: 9,
    };
    const presetUs = { ...seatedBoardUs, symbol: "PRESET.US", preset: true, score: 7 };
    const unpickedPresetUs = { ...seatedBoardUs, symbol: "OTHER.US", preset: true, score: 6 };
    const openLse = { ...seatedBoardUs, symbol: "OPEN.LSE", score: 8 };
    const plan = openMarketBuyPlan([seatedBoardUs, presetUs, unpickedPresetUs, openLse], NOW, {
      focusExchanges: ["US"],
      presetSymbols: ["PRESET.US"],
    });
    assert.deepEqual(
      plan.due.map((item) => item.symbol),
      ["OPEN.LSE", "SEATED.US", "PRESET.US"]
    );
  });
});
