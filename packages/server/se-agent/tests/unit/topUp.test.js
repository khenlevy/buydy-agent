import assert from "node:assert/strict";
import test from "node:test";
import { evaluateBookCheck } from "../../src/decisions/bookCheck.js";
import { evaluateConcentration } from "../../src/decisions/concentration.js";
import { topUpCandidates, topUpRoomUsd } from "../../src/decisions/openMarket/topUp.js";
import { executeOpenMarketBuy } from "../../src/decisions/openMarketBuy.js";

const sizing = { equityUsd: 8000, tranchePct: 5 }; // normal size $400
const position = (over = {}) => ({
  buydySymbol: "PXT.TO",
  quantity: 11,
  marketValue: 156,
  unrealizedPnl: 14,
  ...over,
});

test("only a winner under half its normal size has room, up to that size", () => {
  assert.equal(topUpRoomUsd(position(), sizing), 244);
  assert.equal(topUpRoomUsd(position({ marketValue: 200 }), sizing), 0);
  assert.equal(topUpRoomUsd(position({ unrealizedPnl: -1 }), sizing), 0);
  assert.equal(topUpRoomUsd(position({ unrealizedPnl: 0 }), sizing), 0);
  assert.equal(topUpRoomUsd(position({ unrealizedPnl: null }), sizing), 0);
  assert.equal(topUpRoomUsd(position({ quantity: 0, marketValue: 0 }), sizing), 0);
  assert.equal(topUpRoomUsd(position(), { equityUsd: null, tranchePct: 5 }), 0);
  assert.equal(topUpRoomUsd(null, sizing), 0);
});

test("candidates are the agent's own, on an open market, without a working order", () => {
  const now = new Date("2027-01-05T16:00:00.000Z"); // Tuesday: Toronto and New York trade, Tokyo does not.
  const rows = [
    position(),
    position({ buydySymbol: "AAA.US", marketValue: 90 }),
    position({ buydySymbol: "MINE.US", marketValue: 80 }),
    position({ buydySymbol: "WORK.US", marketValue: 70 }),
    position({ buydySymbol: "7203.TSE", marketValue: 60 }),
  ];
  const queue = topUpCandidates(rows, {
    equityUsd: 8000,
    now,
    workingSymbols: ["WORK.US"],
    isManaged: (symbol) => symbol !== "MINE.US",
  });
  assert.deepEqual(
    queue.map((item) => item.symbol),
    ["AAA.US", "PXT.TO"]
  );
  assert.equal(queue[0].row.topUp, true);
  assert.deepEqual(topUpCandidates(rows, { equityUsd: 8000, now }), []);
});

test("the book check lets a top-up through, but never into a loss", () => {
  const check = (pnl, topUp) =>
    evaluateBookCheck({
      candidateSymbol: "PXT.TO",
      candidateIsin: "CA0000000001",
      topUp,
      positions: [position({ unrealizedPnl: pnl })],
    }).reasons;
  assert.deepEqual(check(14, true), []);
  assert.deepEqual(check(-1, true), ["adding_to_loser"]);
  assert.deepEqual(check(14, false), ["already_held"]);
});

test("a top-up keeps its sector place, and the sector's dollar limit still holds", () => {
  const holdings = (marketValue) =>
    ["PXT.TO", "B.US", "C.US"].map((symbol) => ({
      symbol,
      mapped: true,
      sector: "Energy",
      marketValue,
    }));
  const check = (topUp, value = 150) =>
    evaluateConcentration({
      candidateSymbol: "PXT.TO",
      topUp,
      notionalUsd: 244,
      accountEquityUsd: 8000,
      candidateSector: "Energy",
      holdings: holdings(value),
    }).reasons;
  assert.deepEqual(check(true), []);
  assert.ok(check(false).includes("sector_concentration"));
  assert.ok(check(true, 400).includes("sector_concentration"));
});

test("executeOpenMarketBuy: a top-up is sized to the room left and keeps the first thesis", async () => {
  const placed = [];
  const theses = [];
  const buy = (row, held) =>
    executeOpenMarketBuy({
      row: { type: "stock", decisionInputs: { isin: "US0000000001" }, symbol: "AAA.US", ...row },
      now: new Date("2027-01-05T16:00:00.000Z"),
      allowOrderPlacement: true,
      riskLimits: { firstAddPct: 5, reservedCashPct: 1, requireEntryDecision: false },
      saveThesis: async (thesis) => theses.push(thesis),
      provider: {
        getCompanyDeepDive: async () => ({ companies: [company] }),
        getCompanyDisclosures: async () => ({ items: [] }),
        searchStocksAndUniverse: async () => ({ suggestions: [] }),
      },
      broker: {
        kind: "paper-local",
        getAccountSummary: async () => ({ cash: 7800, netLiquidationUsd: 8000 }),
        getPositions: async () => held,
        listOpenOrders: async () => [],
        getContractLot: async () => ({ lotSize: 1, minSize: 1 }),
        placeOrder: async (order) => {
          placed.push(order);
          return { status: "filled" };
        },
      },
    });
  const company = {
    symbol: "AAA.US",
    company: {
      symbol: "AAA.US",
      sector: "Energy",
      industry: "Oil",
      name: "AAA",
      isin: "US0000000001",
    },
    listing: { country: "USA", currency: "USD", price: 10, cap: 5e10 },
    price: 10,
    models: { dcf: { quality: "HIGH", upsidePct: 0.8, fairValue: 18 } },
    metrics: {
      CurrentPrice: 10,
      valuationDCF: { quality: "HIGH", upsidePct: 0.8, fairValue: 18 },
      ValuationDCF_Upside: 0.8,
      AverageDailyDollarVolume20Usd: 5e8,
      CashROECurrent: 0.2,
      CfoToNetIncomeCurrent: 1.1,
      FCFConversionCurrent: 0.8,
    },
    technicals: { atr14: 0.3, "52WeekHigh": 20 },
  };
  const winner = position({
    buydySymbol: "AAA.US",
    quantity: 10,
    marketValue: 100,
    unrealizedPnl: 5,
  });

  const refusedBuy = await buy({}, [winner]);
  assert.equal(refusedBuy.reason, "already_held");
  const loser = await buy({ topUp: true }, [{ ...winner, unrealizedPnl: -5 }]);
  assert.equal(loser.reason, "already_held");
  const notHeld = await buy({ topUp: true }, []);
  assert.equal(notHeld.reason, "already_held");
  assert.equal(placed.length, 0);

  const result = await buy({ topUp: true }, [winner]);
  assert.equal(result.placed, true, JSON.stringify(result));
  const room = 400 - 100;
  assert.ok(placed[0].quantity >= 1 && placed[0].quantity * placed[0].limitPrice <= room);
  assert.ok(placed[0].quantity * placed[0].limitPrice > room * 0.8);
  assert.equal(theses.length, 0);
});
