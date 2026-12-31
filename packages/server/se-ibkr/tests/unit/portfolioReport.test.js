import assert from "node:assert/strict";
import test from "node:test";
import { createGatewayHttp } from "../../src/adapter/gatewayHttp.js";
import { mapIbkrPositionRow } from "../../src/adapter/mapIbkrPortfolioRows.js";
import {
  createPortfolioReport,
  mapHoldingReading,
  mapIbkrPerformance,
} from "../../src/adapter/portfolioReport.js";

const ctx = {
  conidToSymbol: new Map([[1, "TFI.PA"]]),
  fx: { lookup: () => 1.058942 },
};
const LOSER = {
  conid: 1,
  currency: "EUR",
  position: 20,
  avgPrice: 6.73,
  mktPrice: 6.65281345,
  mktValue: 133.06,
  unrealizedPnl: -1.54,
  realizedPnl: 0,
  baseUnrealizedPnl: null,
  baseRealizedPnl: null,
};

test("a losing non-USD position keeps its loss, and a missing P&L is not a zero", () => {
  const row = mapIbkrPositionRow(LOSER, ctx);
  assert.equal(row.unrealizedPnl.toFixed(4), "-1.6308");
  assert.equal(row.realizedPnl, 0);
  assert.equal(mapIbkrPositionRow({ ...LOSER, unrealizedPnl: null }, ctx).unrealizedPnl, null);
});

test("performance maps IBKR's daily time-weighted series and refuses another kind", () => {
  const body = {
    pm: "TWR",
    cps: {
      freq: "D",
      dates: ["20261215", "20261216"],
      data: [{ id: "A", returns: [0, -0.05] }],
    },
    nav: {
      dates: ["20261215", "20261216"],
      data: [{ id: "A", navs: [3000, 7900] }],
    },
  };
  assert.deepEqual(mapIbkrPerformance(body, "A"), [
    { date: "2026-12-15", nav: 3000, growth: 1 },
    { date: "2026-12-16", nav: 7900, growth: 0.95 },
  ]);
  assert.equal(mapIbkrPerformance({ ...body, pm: "MWR" }, "A"), null);
  assert.equal(mapIbkrPerformance(body, "B"), null);
});

test("day figures convert to USD, and a rounded or missing field stays null", () => {
  const position = mapIbkrPositionRow(LOSER, ctx);
  const row = mapHoldingReading({ 78: "0.40", 83: 0.3, 7672: "0.63" }, position);
  assert.equal(row.changePct, 0.003);
  assert.equal(row.dailyPnl.toFixed(4), "0.4236");
  assert.equal(row.dividendYieldPct, 0.63 / 6.65281345);
  assert.equal(row.dividendAmount.toFixed(4), "13.3427");
  assert.equal(mapHoldingReading({ 78: "5.36K" }, position).dailyPnl, null);
  assert.equal(mapHoldingReading({ 78: "5.36K", "78_raw": 5360 }, position).dailyPnl > 0, true);
  assert.equal(mapHoldingReading({}, position).changePct, null);
});

test("readings skip closed positions and are keyed by symbol", async () => {
  const paths = [];
  const report = createPortfolioReport({
    accountId: "A",
    usingCustomFetch: true,
    primer: {},
    http: {
      requestIbkr: async (path) => {
        paths.push(path);
        return [{ conid: 1, 83: -1 }];
      },
    },
  });
  const out = await report.getHoldingReadings([
    mapIbkrPositionRow(LOSER, ctx),
    { conid: 2, symbol: "X.US", quantity: 0 },
  ]);
  assert.deepEqual(Object.keys(out), ["TFI.PA"]);
  assert.equal(out["TFI.PA"].changePct, -0.01);
  assert.match(paths[0], /conids=1&/);
});

test("a refused report never latches the session as lost; a normal read still does", async () => {
  const seen = [];
  const http = createGatewayHttp({
    gatewayUrl: "https://127.0.0.1:5055",
    fetchFn: async () => ({ ok: false, status: 403, text: async () => "{}" }),
    timeoutMs: 1000,
    circuit: {
      assertRequestAllowed() {},
      recordHttpResult: (path) => seen.push(path),
    },
    pacer: { schedule: (_p, _m, run) => run() },
    onAuthRejected: () => seen.push("reset"),
    unauthorizedNotifier: {
      notify: () => seen.push("notify"),
      clearOnAuthenticatedProbe() {},
    },
  });
  await assert.rejects(http.requestIbkr("/pa/performance", {}, { isReportRead: true }));
  assert.deepEqual(seen, []);
  await assert.rejects(http.requestIbkr("/portfolio/accounts"));
  assert.deepEqual(seen, ["/portfolio/accounts", "reset", "notify"]);
});

test("account totals read IBKR's day P&L, value, unrealized, realized and cash", async () => {
  const { mapAccountTotals } = await import("../../src/adapter/portfolioReport.js");
  const totals = mapAccountTotals(
    { upnl: { "U1.Core": { dpl: 8.04, nl: 8135.62, upl: 55.48 } } },
    { BASE: { realizedpnl: -5.75, cashbalance: 4202.11, netliquidationvalue: 1 }, USD: {} },
    "U1"
  );
  assert.deepEqual(totals, {
    netLiquidationUsd: 8135.62,
    dailyPnl: 8.04,
    unrealizedPnl: 55.48,
    realizedPnl: -5.75,
    cash: 4202.11,
  });
  assert.equal(mapAccountTotals(null, null, "U1"), null);
});
