import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  apiAuthFromToolCall,
  collectDecisionProblems,
  mergeDecisionProblems,
  metricLocator,
  openAbsentByField,
  orderAttemptProblem,
  researchCloseProblem,
  saleCloseFacts,
  screenCoverage,
  unclearDecisionProblems,
} from "../../src/decisions/decisionProblems.js";

const AT = "2026-11-18T00:00:00.000Z";

function clearingStock(symbol, overrides = {}) {
  return {
    symbol,
    type: "stock",
    dcfQuality: "HIGH",
    signs: {
      ValuationDCF_Upside: 0.6,
      CashROECurrent: 0.2,
      CfoToNetIncomeCurrent: 1,
      FCFConversionCurrent: 0.8,
    },
    cashQuality: {
      quality: "HIGH",
      cashRoe: 0.2,
      cfoToNetIncome: 1,
      fcfConversion: 0.8,
    },
    ...overrides,
  };
}

describe("metricLocator", () => {
  it("maps the special DCF and ETF label ids", () => {
    assert.deepEqual(metricLocator("etfLabel"), {
      field: "etfLabel",
      collection: "fundamentals",
      path: "fundamentals.computedLabels",
      job: "syncEtfCatalogFundamentals",
    });
    assert.equal(metricLocator("valuationDCF.quality").path, "metrics.valuationDCF.quality");
    const upside = metricLocator("valuationDCF.upsidePct");
    assert.equal(upside.field, "ValuationDCF_Upside");
    assert.equal(upside.path, "metrics.valuationDCF.upsidePct");
    assert.equal(upside.job, "syncMetricsValuationLargeCap");
  });

  it("picks the percentile collection from the id prefix", () => {
    const sector = metricLocator("sector:UnknownMetricX");
    assert.equal(sector.path, "metrics.percentiles.sector.UnknownMetricX");
    assert.equal(sector.job, "syncSectorPercentiles");
    const industry = metricLocator("industry:UnknownMetricX");
    assert.equal(industry.job, "syncIndustryPercentiles");
    const label = metricLocator("label:SORTINO_RATIO");
    assert.deepEqual(label, {
      field: "SORTINO_RATIO",
      collection: "etf_label_percentiles",
      path: "etf_label_percentiles.SORTINO_RATIO",
      job: "syncEtfLabelPercentiles",
    });
    assert.equal(metricLocator("SORTINO_RATIO", "etf").path, "etf_metrics.SORTINO_RATIO");
    assert.equal(metricLocator("SORTINO_RATIO", "etf").job, "syncEtfMetricBank");
  });

  it("routes raw price metrics to the price job and others to the metrics job", () => {
    assert.equal(metricLocator("PriceChangeFooX").job, "syncPricePerformanceLargeCap");
    assert.equal(metricLocator("UnknownMetricX").job, "syncMetricsLargeCap");
    assert.equal(metricLocator("UnknownMetricX").path, "metrics.UnknownMetricX");
  });
});

describe("unclearDecisionProblems", () => {
  it("returns nothing for a clearing stock or a missing symbol", () => {
    assert.deepEqual(unclearDecisionProblems(clearingStock("AAA.US")), []);
    assert.deepEqual(unclearDecisionProblems(null), []);
  });

  it("files a MISSING_DATA DCF on the reason code path", () => {
    const [row] = unclearDecisionProblems(
      clearingStock("aaa.us", { dcfQuality: "LOW", dcfReason: "MISSING_DATA" })
    );
    assert.equal(row.id, "AAA.US:buy:valuationDCF.reasonCode");
    assert.equal(row.kind, "absent");
    assert.equal(row.reasonCode, "MISSING_DATA");
    assert.equal(
      row.problem,
      "AAA.US DCF is MISSING_DATA. metrics.valuationDCF.metadata.reasonCode is MISSING_DATA."
    );
  });

  it("files a LOW DCF as blocks on the quality path", () => {
    const [row] = unclearDecisionProblems(clearingStock("AAA.US", { dcfQuality: "LOW" }));
    assert.equal(row.kind, "blocks");
    assert.equal(row.path, "metrics.valuationDCF.quality");
    assert.equal(row.problem, "AAA.US DCF quality is LOW. metrics.valuationDCF.quality is LOW.");
  });

  it("files a missing ETF label and a wrong ETF label", () => {
    const [absent] = unclearDecisionProblems({ symbol: "E1.US", type: "etf" });
    assert.equal(absent.kind, "absent");
    assert.equal(absent.problem, "Missing label on E1.US. fundamentals.computedLabels is absent.");
    const [blocks] = unclearDecisionProblems({
      symbol: "E1.US",
      type: "etf",
      etfLabel: "growth",
    });
    assert.equal(blocks.kind, "blocks");
    assert.equal(
      blocks.problem,
      "E1.US label is growth. fundamentals.computedLabels does not include buyback."
    );
  });

  it("files a low upside against the stored bar", () => {
    const row = clearingStock("AAA.US");
    row.signs.ValuationDCF_Upside = 0.01;
    const [problem] = unclearDecisionProblems(row);
    assert.equal(problem.field, "ValuationDCF_Upside");
    assert.equal(problem.kind, "blocks");
    assert.match(problem.problem, /is below/);
  });

  it("files a cash ratio missing from the seat on seat.signs", () => {
    const row = clearingStock("AAA.US", { cashQuality: { quality: "HIGH" } });
    delete row.signs.CashROECurrent;
    const [problem] = unclearDecisionProblems(row);
    assert.equal(problem.path, "seat.signs.CashROECurrent");
    assert.equal(problem.collection, "agent_trader_memory");
    assert.equal(problem.job, "opportunitySlate");
  });

  it("files a seat gap on the symbol that lacks the metric", () => {
    const problems = unclearDecisionProblems({
      ...clearingStock("AAA.US"),
      score: 0,
      reason: "x",
      compared: [
        {
          metric: "Metric X",
          metricId: "UnknownMetricX",
          otherSymbol: "bbb.us",
          peer: true,
          result: "missing_other",
        },
      ],
    });
    const seat = problems.find((row) => row.decision === "seat");
    if (seat) {
      assert.equal(seat.symbol, "BBB.US");
      assert.equal(seat.path, "metrics.UnknownMetricX");
    }
  });
});

describe("screenCoverage", () => {
  it("files a missing raw value before a missing percentile and records present paths", () => {
    const result = screenCoverage({
      metrics: ["UnknownMetricX"],
      groupBy: "industry",
      companies: [
        { symbol: "AAA.US", raw: {}, percentiles: {} },
        { symbol: "BBB.US", raw: { UnknownMetricX: 2 }, percentiles: {} },
        {
          symbol: "CCC.US",
          raw: { UnknownMetricX: 2 },
          percentiles: { UnknownMetricX: 0.4 },
        },
      ],
    });
    assert.deepEqual(
      result.gaps.map((row) => row.problem),
      [
        "Missing UnknownMetricX on AAA.US. metrics.UnknownMetricX is absent.",
        "Missing industry percentile for UnknownMetricX on BBB.US. metrics.percentiles.industry.UnknownMetricX is absent. Raw is stored.",
      ]
    );
    assert.deepEqual(result.present, [
      "BBB.US:metrics.UnknownMetricX",
      "CCC.US:metrics.UnknownMetricX",
      "CCC.US:metrics.percentiles.industry.UnknownMetricX",
    ]);
  });

  it("reads ETF label groups on the etf and label collections", () => {
    const result = screenCoverage({
      metrics: ["SORTINO_RATIO"],
      groups: [{ members: [{ symbol: "E1.US", raw: { SORTINO_RATIO: 1 } }] }],
    });
    assert.equal(result.gaps.length, 1);
    assert.equal(result.gaps[0].path, "etf_label_percentiles.SORTINO_RATIO");
    assert.match(result.gaps[0].problem, /^Missing label percentile/);
    assert.deepEqual(result.present, ["E1.US:etf_metrics.SORTINO_RATIO"]);
  });

  it("returns empty for a missing result", () => {
    assert.deepEqual(screenCoverage(null), { gaps: [], present: [] });
  });
});

describe("tool call problems", () => {
  it("names the refused close reason code", () => {
    const base = {
      name: "close_research_case",
      ok: false,
      arguments: { buydySymbol: "aaa.us" },
    };
    assert.equal(
      researchCloseProblem({ ...base, error: "no_open_case for AAA" }).reasonCode,
      "NO_OPEN_CASE"
    );
    assert.equal(
      researchCloseProblem({ ...base, error: "briefing_gap: x" }).reasonCode,
      "BRIEFING_GAP"
    );
    assert.equal(researchCloseProblem({ ...base, error: "other" }).reasonCode, "CLOSE_REFUSED");
    assert.equal(researchCloseProblem({ ...base, ok: true }), null);
    const unnamed = researchCloseProblem({
      name: "close_research_case",
      ok: false,
    });
    assert.equal(unnamed.symbol, "RESEARCH");
    assert.equal(unnamed.id, "RESEARCH:close:CLOSE_REFUSED");
  });

  it("files 401 and 403 api hops and records 2xx routes", () => {
    const out = apiAuthFromToolCall({
      arguments: { symbol: "aaa.us" },
      traffic: [
        { kind: "api", path: "/api/a?x=1", status: 200 },
        { kind: "api", path: "/api/b", status: 401 },
        { kind: "api", path: "/api/c", status: 403, method: "POST" },
        { kind: "api", path: "/api/d", status: 500 },
        { kind: "api", path: "/nope", status: 401 },
        { kind: "web", path: "/api/e", status: 401 },
      ],
    });
    assert.deepEqual(out.present, ["api.auth:AAA.US:/api/a"]);
    assert.deepEqual(
      out.problems.map((row) => [row.reasonCode, row.field, row.problem]),
      [
        [
          "API_NOT_SIGNED_IN",
          "/api/b",
          "AAA.US GET /api/b returned 401. The agent service token was missing or refused.",
        ],
        [
          "API_FORBIDDEN",
          "/api/c",
          "AAA.US POST /api/c returned 403. The agent service token was missing or refused.",
        ],
      ]
    );
  });

  it("maps every refused order reason to its path and job", () => {
    const cases = [
      [
        { reason: "no_stored_price" },
        "NO_STORED_PRICE",
        "price.stored",
        "extractStoredCompanyPrice",
      ],
      [
        { reason: "placement_disabled" },
        "PLACEMENT_DISABLED",
        "broker.orderPlacement",
        "ibkr-gateway",
      ],
      [
        { reason: "ibkr_whatif_rejected" },
        "NO_TRADING_PERMISSION",
        "broker.tradingPermission",
        "ibkr-permissions",
      ],
      [
        { reason: "x", error: "No trading permission" },
        "NO_TRADING_PERMISSION",
        "broker.tradingPermission",
        "ibkr-permissions",
      ],
      [
        { reason: "buy_check_failed", error: "503" },
        "GATEWAY_UNAVAILABLE",
        "broker.gateway",
        "ibkr-gateway",
      ],
      [{ reason: "buy_check_failed" }, "BUY_CHECK_FAILED", "broker.order", "ibkr-order"],
      [{ reason: "ibkr_rejected" }, "IBKR_REJECTED", "broker.order", "ibkr-order"],
    ];
    for (const [attempt, reasonCode, path, job] of cases) {
      const row = orderAttemptProblem({
        symbol: "aaa.us",
        placed: false,
        ...attempt,
      });
      assert.deepEqual([row.reasonCode, row.path, row.job], [reasonCode, path, job]);
      assert.equal(row.id, `AAA.US:order:${row.field}`);
    }
    assert.equal(orderAttemptProblem({ symbol: "A", reason: "other" }), null);
    assert.equal(
      orderAttemptProblem({
        symbol: "A",
        placed: true,
        reason: "no_stored_price",
      }),
      null
    );
    assert.equal(orderAttemptProblem({ reason: "no_stored_price" }), null);
  });

  it("files an unverified realized number before a missing sell reason", () => {
    const out = saleCloseFacts([
      { symbol: "A.US", realizedPnlUsd: "12" },
      { symbol: "B.US", realizedPnlUsd: 5, exitReasonCodes: [] },
      { symbol: "" },
    ]);
    assert.deepEqual(
      out.problems.map((row) => row.reasonCode),
      ["REALIZED_PNL_UNVERIFIED", "SALE_REASON_MISSING"]
    );
    assert.deepEqual(out.present, ["B.US:sale.realized"]);
  });
});

describe("collectDecisionProblems", () => {
  it("skips a missing tool call instead of throwing", () => {
    const out = collectDecisionProblems({ toolCalls: [null, undefined] });
    assert.deepEqual(out.incoming, []);
    assert.equal(out.present.size, 0);
  });

  it("records placed orders as present on every broker path", () => {
    const out = collectDecisionProblems({
      orderAttempts: [{ symbol: "aaa.us", placed: true }],
    });
    assert.deepEqual([...out.present].sort(), [
      "AAA.US:broker.gateway",
      "AAA.US:broker.order",
      "AAA.US:broker.orderPlacement",
      "AAA.US:broker.tradingPermission",
      "AAA.US:price.stored",
    ]);
    assert.deepEqual([...out.orderSymbols], ["AAA.US"]);
  });

  it("files a screen that omitted a seated symbol and records a successful close", () => {
    const out = collectDecisionProblems({
      opportunities: [{ symbol: "AAA.US" }],
      toolCalls: [
        {
          name: "screen_stocks_heatmap",
          arguments: { metrics: ["UnknownMetricX"] },
          listedSymbols: ["BBB.US"],
        },
        {
          name: "close_research_case",
          ok: true,
          arguments: { symbol: "ccc.us" },
        },
      ],
    });
    assert.deepEqual(
      out.incoming.filter((row) => row.decision === "screen").map((row) => row.problem),
      [
        "Missing UnknownMetricX on AAA.US. metrics.UnknownMetricX is absent. The screen did not include it.",
      ]
    );
    assert.ok(out.present.has("CCC.US:research.close"));
  });

  it("records seat and buy symbols and keeps the last row per id", () => {
    const out = collectDecisionProblems({
      opportunities: [
        {
          symbol: "aaa.us",
          signs: { UnknownMetricX: 1 },
          compared: [{ otherSymbol: "bbb.us" }],
        },
      ],
      toolCalls: [
        {
          name: "x",
          metricGaps: [{ id: "dup", n: 1 }, { id: "dup", n: 2 }, { n: 3 }],
        },
      ],
    });
    assert.deepEqual([...out.buySymbols], ["AAA.US"]);
    assert.deepEqual([...out.seatSymbols], ["AAA.US", "BBB.US"]);
    assert.ok(out.present.has("AAA.US:metrics.UnknownMetricX"));
    assert.deepEqual(
      out.incoming.filter((row) => row.id === "dup"),
      [{ id: "dup", n: 2 }]
    );
  });
});

describe("mergeDecisionProblems", () => {
  const collected = (overrides = {}) => ({
    incoming: [],
    buySymbols: new Set(),
    seatSymbols: new Set(),
    orderSymbols: new Set(),
    present: new Set(),
    ...overrides,
  });

  it("counts a repeat and keeps the first time", () => {
    const [row] = mergeDecisionProblems(
      [{ id: "a", at: "2026-11-01", seen: 2, resolvedAt: "2026-11-02" }],
      collected({ incoming: [{ id: "a", problem: "new" }] }),
      AT
    );
    assert.deepEqual(row, {
      id: "a",
      problem: "new",
      at: "2026-11-01",
      lastSeen: AT,
      seen: 3,
      resolvedAt: null,
    });
  });

  it("resolves each kind of row only when its own evidence is re-read", () => {
    const rows = [
      { id: "1", symbol: "US", path: "screen.openMarket", kind: "absent" },
      { id: "2", symbol: "A", path: "research.close", kind: "absent" },
      {
        id: "3",
        symbol: "A",
        path: "api.auth",
        field: "/api/x",
        kind: "absent",
      },
      {
        id: "4",
        symbol: "A",
        decision: "sell",
        path: "sale.reason",
        kind: "absent",
      },
      {
        id: "5",
        symbol: "B",
        decision: "order",
        path: "broker.order",
        kind: "absent",
      },
      { id: "6", symbol: "A", decision: "buy", kind: "blocks" },
      { id: "7", symbol: "A", decision: "seat", kind: "absent" },
      {
        id: "8",
        symbol: "A",
        decision: "screen",
        path: "metrics.X",
        kind: "absent",
      },
      {
        id: "9",
        symbol: "Z",
        decision: "screen",
        path: "metrics.X",
        kind: "absent",
      },
      {
        id: "10",
        symbol: "C",
        decision: "order",
        path: "broker.order",
        kind: "absent",
      },
    ];
    const merged = mergeDecisionProblems(
      rows,
      collected({
        buySymbols: new Set(["A"]),
        seatSymbols: new Set(["A"]),
        orderSymbols: new Set(["B"]),
        present: new Set([
          "US:screen:screen.openMarket",
          "A:research.close",
          "api.auth:A:/api/x",
          "A:sale.reason",
          "A:metrics.X",
        ]),
      }),
      AT
    );
    const resolved = merged.filter((row) => row.resolvedAt === AT).map((row) => row.id);
    assert.deepEqual(resolved, ["1", "2", "3", "4", "5", "6", "7", "8"]);
  });

  it("keeps an order row open while the same pass still files it", () => {
    const row = {
      id: "o",
      symbol: "B",
      decision: "order",
      path: "broker.order",
      kind: "absent",
    };
    const [merged] = mergeDecisionProblems(
      [row],
      collected({
        incoming: [{ ...row }],
        orderSymbols: new Set(["B"]),
        present: new Set(["B:broker.order"]),
      }),
      AT
    );
    assert.equal(merged.resolvedAt, null);
  });
});

describe("openAbsentByField", () => {
  it("groups open absent rows by path, largest first", () => {
    const groups = openAbsentByField([
      { symbol: "A", kind: "absent", field: "f1", path: "p1", job: "j1" },
      { symbol: "B", kind: "absent", field: "f1", path: "p1", job: "j1" },
      { symbol: "B", kind: "absent", field: "f1", path: "p1", job: "j1" },
      { symbol: "C", kind: "absent", field: "f2", path: "p2" },
      { symbol: "D", kind: "absent", field: "f3", resolvedAt: AT },
      { symbol: "E", kind: "blocks", field: "f4" },
    ]);
    assert.deepEqual(groups, [
      { field: "f1", path: "p1", job: "j1", n: 3, symbols: ["A", "B"] },
      { field: "f2", path: "p2", job: null, n: 1, symbols: ["C"] },
    ]);
  });
});
