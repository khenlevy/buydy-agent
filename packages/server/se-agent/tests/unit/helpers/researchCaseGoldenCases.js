/**
 * Characterization matrix for src/research/researchCase.js and researchController.js.
 * Every case returns plain JSON so the golden fixture pins today's behaviour exactly.
 */
import * as rc from "../../../src/research/researchCase.js";
import * as ctl from "../../../src/research/researchController.js";
import { createMemoryResearchStore } from "../../../src/research/researchStore.js";

export const CLOCKS = Object.freeze({
  us: new Date("2026-10-29T17:00:00.000Z"),
  eu: new Date("2026-10-29T10:00:00.000Z"),
  asia: new Date("2026-10-29T02:00:00.000Z"),
  weekend: new Date("2026-10-31T12:00:00.000Z"),
});

const SYMBOLS = [
  "AAPL.US",
  "msft.us",
  "TSLA.US",
  "SAP.XETRA",
  "VOD.LSE",
  "7203.TSE",
  "BHP.AU",
  "005930.KO",
  "SHOP.TO",
  "ODD.NOPE",
  "",
  null,
];

function plain(value) {
  if (value instanceof Map) return { __map: [...value.entries()].map(([k, v]) => [k, plain(v)]) };
  if (value instanceof Set) return { __set: [...value].map(plain) };
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) out[k] = "__undefined";
      else out[k] = plain(v);
    }
    return out;
  }
  if (value === undefined) return "__undefined";
  return value;
}

function attempt(fn) {
  try {
    return plain(fn());
  } catch (error) {
    return { __throws: String(error?.message || error) };
  }
}

async function attemptAsync(fn) {
  try {
    return plain(await fn());
  } catch (error) {
    return { __throws: String(error?.message || error) };
  }
}

const deepDive = {
  companies: [
    {
      symbol: "AAPL.US",
      sourceAsOf: "2026-10-27T00:00:00.000Z",
      company: { sector: "Technology", industry: "Consumer Electronics" },
      models: {
        dcf: {
          upsidePct: 0.62,
          quality: "HIGH",
          sourceAsOf: "2026-10-28T00:00:00.000Z",
        },
        lynch: { upsidePct: 0.12, quality: "MEDIUM" },
      },
      metrics: {
        PriceChange1Y: 0.21,
        EBITDACurrent: 1234567.891,
        NetDebtToEBITDACurrent: 0.42,
        DebtToEquityCurrent: 1.9,
        PriceToEarningsCurrent: 28.123456,
        CashROECurrent: 0.31,
        CfoToNetIncomeCurrent: 1.12,
        FCFConversionCurrent: 0.94,
        Junk: "abc",
        Empty: "",
        cashQuality: {
          cashRoe: 0.31,
          cfoToNetIncome: 1.12,
          fcfConversion: 0.94,
          quality: "HIGH",
          sourceAsOf: "2026-10-28T00:00:00.000Z",
        },
      },
      percentiles: {
        asOf: "2026-10-28",
        sector: {
          EBITDACurrent: 0.8,
          ValuationDCF_Upside: 0.7,
          PriceToEarningsCurrent: 0.3,
        },
        industry: { EBITDACurrent: 0.9 },
      },
    },
  ],
};

const naDive = {
  companies: [
    {
      symbol: "TSLA.US",
      models: {
        dcf: { quality: "N/A", reasonCode: "NEG_FCF", upsidePct: null },
        lynch: { upsidePct: -0.83, quality: "MEDIUM", sourceAsOf: "bad-date" },
      },
      metrics: { PriceChange1Y: 0.47 },
    },
  ],
};

const staleDive = {
  companies: [
    {
      symbol: "SAP.XETRA",
      sector: "Technology",
      models: {
        dcf: {
          upsidePct: 0.8,
          quality: "HIGH",
          sourceAsOf: "2026-10-01T00:00:00.000Z",
        },
      },
      metrics: {
        CashROECurrent: 0.2,
        cashQuality: {
          cashRoe: 0.2,
          cfoToNetIncome: 0.1,
          fcfConversion: -0.2,
          quality: "LOW",
          reasonCode: "NON_POSITIVE_RATIO",
          sourceAsOf: "2026-10-01T00:00:00.000Z",
        },
        percentiles: { asOf: "2026-10-02" },
      },
    },
  ],
};

const filings = {
  items: [
    {
      title: "  Quarterly   report Q3  ",
      publishedAt: "2026-10-20T00:00:00.000Z",
      classification: "earnings",
      fundamentals: { revenue: 10 },
    },
    {
      title: "Quarterly report Q3",
      publishedAt: "2026-10-21T00:00:00.000Z",
      reasonCode: "dup",
    },
    {
      title: "Board change",
      publishedAt: "not a date",
      classification: "governance",
    },
    { title: "x".repeat(120), publishedAt: "2026-09-01T00:00:00.000Z" },
  ],
  unreachable: [{ title: "Missing pdf", reasonCode: "no_attachment_url" }],
};

const etfScreen = {
  groups: [
    {
      labelId: "buyback",
      members: [
        {
          symbol: "pkw.us",
          raw: {
            etfExpenseRatio: 0.0062,
            dividendYield: 0.011,
            marketCap: 1.5e9,
          },
          percentiles: {
            etfExpenseRatio: 0.3,
            dividendYield: 0.6,
            marketCap: 0.9,
          },
        },
        {
          symbol: "SPYB.US",
          raw: { etfReturn1Y: 0.15 },
          labelPercentiles: { etfReturn1Y: 0.8, etfTop10Weight: 0.2 },
        },
        { symbol: null },
      ],
    },
    {
      id: "growth",
      children: [{ symbol: "QQQ.US", labelId: "growth-large", raw: {}, percentiles: {} }],
    },
  ],
  rows: [
    {
      symbol: "PKW.US",
      raw: { etfHoldingsCount: 100 },
      percentiles: { dividendYield: 0.9 },
    },
  ],
};

const stockScreen = {
  matchedCountAfterFilter: 7,
  metrics: ["ValuationDCF_Upside"],
  companies: [
    {
      symbol: "aapl.us",
      opportunityScore: 0.8,
      percentiles: { ValuationDCF_Upside: 0.7 },
    },
    {
      symbol: "MSFT.US",
      opportunityScore: "0.9",
      percentiles: { "valuationDCF.upsidePct": 0.4 },
    },
    { symbol: "SAP.XETRA", opportunityScore: null },
    { symbol: "AAPL.US", opportunityScore: 0.1 },
    { symbol: "7203.TSE", opportunityScore: 0.5 },
    { symbol: "BHP.AU", opportunityScore: 0.5 },
  ],
  earningsReportDates: { "SAP.XETRA": "2026-11-20", "MSFT.US": "2026-10-30" },
};

const triageScreen = {
  companies: [{ symbol: "AAPL.US", opportunityScore: 0.3 }],
  rankOrder: [
    { symbol: "aapl.us", standing: 0.9, dcf: 0.5 },
    { symbol: "AAPL.US", standing: 0.8 },
    { symbol: "MSFT.US", standing: "x" },
    { symbol: "SAP.XETRA", standing: 0.4 },
    { symbol: "7203.TSE", standing: 0.3 },
    { symbol: "BHP.AU", standing: 0.2 },
    { symbol: "VOD.LSE", standing: 0.1 },
  ],
  readySymbols: ["AAPL.US", "SAP.XETRA", "7203.TSE", "BHP.AU", "VOD.LSE", "SHOP.TO"],
  unreadableSymbols: ["MSFT.US", "005930.KO"],
  storeRejects: [{ symbol: "TSLA.US", reason: "DCF quality LOW" }, { symbol: "AAPL.US" }],
};

const triageRowsScreen = {
  triageRows: [
    {
      symbol: "AAPL.US",
      sector: "Technology",
      raw: { LoserDislocationScore: 3 },
      metrics: {
        ValuationDCF_Upside: 0.8,
        valuationDCF: { quality: "HIGH" },
        cashQuality: {
          quality: "HIGH",
          cashRoe: 0.2,
          cfoToNetIncome: 1,
          fcfConversion: 1,
        },
      },
    },
    {
      symbol: "MSFT.US",
      sector: "Technology",
      raw: { LoserDislocationScore: 5 },
    },
    {
      symbol: "SHOP.TO",
      sector: "Technology",
      dcfQuality: "HIGH",
      raw: { LoserDislocationScore: 4, ValuationDCF_Upside: 0.9 },
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.3,
        cfoToNetIncome: 1.2,
        fcfConversion: 0.8,
      },
      percentiles: {
        sector: { LoserDislocationScore: 0.9, NetDebtToEBITDACurrent: 0.6 },
      },
    },
    {
      symbol: "BHP.AU",
      sector: "Materials",
      dcfQuality: "HIGH",
      raw: { LoserDislocationScore: 4, ValuationDCF_Upside: 0.9 },
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.3,
        cfoToNetIncome: 1.2,
        fcfConversion: 0.8,
      },
      percentiles: {
        sector: { LoserDislocationScore: 0.9, NetDebtToEBITDACurrent: 0.6 },
      },
    },
    {
      symbol: "SAP.XETRA",
      sector: "Technology",
      raw: { LoserDislocationScore: 2 },
    },
    { symbol: "7203.TSE", sector: "Autos", raw: { LoserDislocationScore: 1 } },
  ],
};

function indexDoc(symbol, rankScore, extra = {}) {
  return {
    symbol,
    buyBarEligible: true,
    rankScore,
    sector: "Technology",
    assetType: "stock",
    archetype: "DEEP_VALUE_COMPOUNDER",
    ...extra,
  };
}

const indexDocs = [
  indexDoc("AAPL.US", 9),
  indexDoc("MSFT.US", 8, { sector: "Health" }),
  indexDoc("TSLA.US", 7),
  indexDoc("SAP.XETRA", 6),
  indexDoc("VOD.LSE", 5),
  indexDoc("7203.TSE", 4),
  indexDoc("8306.TSE", 3),
  indexDoc("9984.TSE", 2),
  indexDoc("BHP.AU", 1),
  indexDoc("SHOP.TO", 1),
  indexDoc("AMX.MX", 1),
  indexDoc("PKW.US", 2, {
    assetType: "ETF",
    archetype: "BUYBACK_ETF_DISLOCATION",
  }),
  indexDoc("IGNORED.US", 2, { buyBarEligible: false }),
  indexDoc("NOPE.NOPE", 2),
  { symbol: "", buyBarEligible: true, exchange: "US" },
];

function stockCase(now, overrides = {}) {
  const evidence = rc.evidenceFromToolResult("get_company_deep_dive", deepDive);
  return {
    symbol: "AAPL.US",
    status: "OPEN",
    callsUsed: 3,
    passCount: 1,
    completedOperations: ["deep_dive"],
    startedAt: new Date(now.getTime() - 60_000).toISOString(),
    findings: evidence.findings,
    ...overrides,
  };
}

function receiptCases(now) {
  const filingEv = rc.evidenceFromToolResult("get_company_disclosures", filings);
  const peerEv = rc.evidenceFromToolResult("get_metric_peer_evidence", {
    targetCompany: { rankInGroup: 2, totalInGroup: 9 },
    group: { rankedCompanies: 9, status: "ok" },
  });
  let full = stockCase(now);
  full = { ...full, ...rc.mergeFindings(full, filingEv) };
  full = { ...full, ...rc.mergeFindings(full, peerEv) };
  const na = {
    symbol: "TSLA.US",
    status: "OPEN",
    findings: rc.evidenceFromToolResult("get_company_deep_dive", naDive).findings,
    priorContext: rc.priorDeferredContext({
      status: "DEFERRED",
      closedAt: new Date(now.getTime() - 3 * 24 * 3600_000).toISOString(),
      reason: "budget",
      remainingQuestions: ["q1", "q2", "q3"],
    }),
  };
  const stale = {
    symbol: "SAP.XETRA",
    status: "OPEN",
    callsUsed: 1,
    findings: rc.evidenceFromToolResult("get_company_deep_dive", staleDive).findings,
    completedOperations: ["deep_dive", "filing_review"],
  };
  const etfEv = rc.evidenceFromToolResult("screen_etf_heatmap", {
    ...etfScreen,
    focusedSymbol: "pkw.us",
  });
  const etf = { symbol: "PKW.US", status: "OPEN", findings: etfEv.findings };
  const etfNonBuyback = {
    symbol: "QQQ.US",
    status: "OPEN",
    findings: rc.evidenceFromToolResult("screen_etf_heatmap", {
      ...etfScreen,
      focusedSymbol: "QQQ.US",
    }).findings,
  };
  return {
    full: attempt(() => rc.formatCaseReceipt(full, now)),
    na: attempt(() => rc.formatCaseReceipt(na, now)),
    stale: attempt(() => rc.formatCaseReceipt(stale, now)),
    etf: attempt(() => rc.formatCaseReceipt(etf, now)),
    etfNonBuyback: attempt(() => rc.formatCaseReceipt(etfNonBuyback, now)),
    closed: attempt(() => rc.formatCaseReceipt({ ...full, status: "REJECTED" }, now)),
    empty: attempt(() => rc.formatCaseReceipt({ symbol: "X.US" }, now)),
    none: attempt(() => rc.formatCaseReceipt(null, now)),
    gapsFull: attempt(() => rc.caseGapPhrases(full.findings)),
    gapsNa: attempt(() => rc.caseGapPhrases(na.findings)),
    gapsEtf: attempt(() => rc.caseGapPhrases(etf.findings)),
    closeLine: attempt(() =>
      rc.formatCloseLine({
        ...rc.closeCase(full, "DEFERRED", now, { reason: "Needs filings" }),
        nextSymbol: "MSFT.US",
      })
    ),
    closeLineQualified: attempt(() => rc.formatCloseLine(rc.closeCase(na, "QUALIFIED", now))),
    nextAction: attempt(() => rc.nextResearchAction(full, now)),
    isClose: attempt(() => rc.isCloseStepAction(full, now)),
  };
}

function evidenceCases(now) {
  return {
    errTransient: attempt(() => rc.evidenceFromToolResult("x", null, "fetch failed: 503")),
    errHard: attempt(() => rc.evidenceFromToolResult("x", null, "bad input ".repeat(40))),
    deep: attempt(() => rc.evidenceFromToolResult("get_company_deep_dive", deepDive)),
    deepBare: attempt(() =>
      rc.evidenceFromToolResult("get_company_deep_dive", deepDive.companies[0])
    ),
    deepNa: attempt(() => rc.evidenceFromToolResult("get_company_deep_dive", naDive)),
    deepStale: attempt(() => rc.evidenceFromToolResult("get_company_deep_dive", staleDive)),
    deepEmpty: attempt(() => rc.evidenceFromToolResult("get_company_deep_dive", null)),
    filings: attempt(() => rc.evidenceFromToolResult("get_company_disclosures", filings)),
    filingsNoNumbers: attempt(() =>
      rc.evidenceFromToolResult("get_company_disclosures", {
        disclosures: [{ title: "a", publishedAt: "2026-01-01" }],
      })
    ),
    filingsEmpty: attempt(() => rc.evidenceFromToolResult("get_company_disclosures", {})),
    peer: attempt(() =>
      rc.evidenceFromToolResult("get_metric_peer_evidence", {
        targetCompany: { rankInGroup: "3" },
        group: { validRawValues: 12, totalCompanies: 40, reason: "thin" },
      })
    ),
    peerEmpty: attempt(() => rc.evidenceFromToolResult("get_metric_peer_evidence", {})),
    etfFocused: attempt(() =>
      rc.evidenceFromToolResult("screen_etf_heatmap", {
        ...etfScreen,
        focusedSymbol: "pkw.us",
      })
    ),
    etfMissing: attempt(() =>
      rc.evidenceFromToolResult("screen_etf_heatmap", {
        ...etfScreen,
        focusedSymbol: "ZZZ.US",
      })
    ),
    etfList: attempt(() => rc.evidenceFromToolResult("screen_etf_heatmap", etfScreen)),
    screenEtfs: attempt(() => rc.evidenceFromToolResult("screen_etfs", etfScreen)),
    screen: attempt(() => rc.evidenceFromToolResult("screen_stocks_heatmap", stockScreen)),
    screenTriage: attempt(() => rc.evidenceFromToolResult("screen_stocks_heatmap", triageScreen)),
    screenEmpty: attempt(() => rc.evidenceFromToolResult("screen_stocks_heatmap", {})),
    other: attempt(() => rc.evidenceFromToolResult("describe_metric", {})),
    clockNote: now.toISOString(),
  };
}

function fingerprintCases() {
  const inputs = [
    ["get_company_deep_dive", { symbols: ["msft.us", " aapl.us ", null] }],
    ["get_company_deep_dive", null],
    ["get_company_disclosures", { symbol: "sap.xetra", publishedAfter: "x" }],
    ["get_metric_peer_evidence", { symbol: "a.us", metric: "M" }],
    [
      "get_metric_peer_evidence",
      { symbol: "a.us", metric: "M", groupBy: "industry", groupName: "G" },
    ],
    ["screen_etf_heatmap", { symbol: "pkw.us", labels: ["b", "a", 3], metrics: ["z", "y"] }],
    ["screen_etf_heatmap", {}],
    ["screen_stocks_heatmap", { viewId: "v1", includeCountryIsos: ["US", "DE"] }],
    ["screen_stocks_heatmap", { includeCountryIsos: ["US", "DE"], filters: [{ b: 1, a: 2 }] }],
    ["screen_etfs", { groupName: "g" }],
    ["search_stocks_and_universe", { buydySymbol: "x.us", symbol: "y.us" }],
    ["describe_metric", { symbols: ["q.us"] }],
    ["get_exchange_session", "nope"],
  ];
  return inputs.map(([tool, input]) => attempt(() => rc.fingerprint(tool, input)));
}

function predicateCases() {
  const names = [
    "get_company_deep_dive",
    "get_company_disclosures",
    "get_metric_peer_evidence",
    "search_stocks_and_universe",
    "describe_metric",
    "get_exchange_session",
    "screen_stocks_heatmap",
    "screen_etf_heatmap",
    "screen_etfs",
    "close_research_case",
    undefined,
  ];
  const screens = [
    null,
    "x",
    { viewId: "v", metrics: ["a"], groupName: "g" },
    { metrics: ["a", null, "b"], groupName: "g" },
    { metrics: ["a", "b", "c", "d"], groupName: "g" },
    { metrics: ["a"], groupName: "  " },
    { filters: [{}], groupName: "g" },
    { filters: [{}, {}], groupName: "g" },
    { filters: [{}] },
  ];
  const inputs = [
    null,
    { buydySymbol: " a.us " },
    { symbol: "b.us" },
    { symbols: ["c.us", "d.us"] },
    { symbols: [] },
    { symbol: "  " },
  ];
  const keys = [
    "lynchUpside",
    "sector:EBITDACurrent",
    "industry:PriceToEarningsCurrent",
    "label:etfExpenseRatio",
    "dividendYield",
    "foo",
    null,
  ];
  return {
    tools: names.map((name) => [
      rc.isTickerResearchTool(name),
      rc.isScreenTool(name),
      rc.isGuardedResearchTool(name),
    ]),
    comparison: screens.map((input) => rc.isComparisonScreen(input)),
    symbols: inputs.map((input) => rc.symbolFromInput(input)),
    blocking: ["DEFERRED", "REJECTED", "ERROR", "QUALIFIED", "OPEN", null].map(rc.isBlockingClose),
    signKeys: keys.map(rc.isBriefingSignKey),
    etfMeta: ["etfExpenseRatio", "label:etfReturn1Y", "label:nope", "marketCap", null].map(
      rc.etfMetricMeta
    ),
    isEtf: [null, {}, { etf: { status: "OBSERVED" } }, { etf: { status: "MISSING" } }].map(
      rc.isEtfFindings
    ),
    dcfNa: [
      null,
      {},
      { dcf: { status: "NOT_APPLICABLE" } },
      { dcf: { quality: "N/A" } },
      { dcf: { quality: "N/A", value: 0.1 } },
      { dcf: { status: "OBSERVED" } },
    ].map(rc.dcfIsNotApplicable),
    gapsSet: attempt(() =>
      rc.briefingGapPhrases(new Set(["ValuationDCF_Upside", "sector:ValuationDCF_Upside"]))
    ),
    gapsSigns: attempt(() =>
      rc.briefingGapPhrases(
        {
          lynchUpside: 0.2,
          dcf: { value: 0.3 },
          EBITDACurrent: { value: "5" },
          "industry:EBITDACurrent": 0.4,
          filingNumbers: 1,
        },
        { dcfNotApplicable: true }
      )
    ),
    gapsNaDcf: attempt(() => rc.briefingGapPhrases({}, { dcfNotApplicable: true })),
    etfGaps: attempt(() => rc.etfBriefingGapPhrases({ marketCap: 1, "label:marketCap": 0.2 })),
    standing: [
      null,
      {
        percentiles: {
          etfExpenseRatio: 0.2,
          dividendYield: 0.6,
          etfHoldingsCount: 0.9,
        },
      },
      { labelPercentiles: { marketCap: "0.3333" } },
      { percentiles: {} },
    ].map(rc.etfPercentileStanding),
    ranks: attempt(() => rc.screenRanks(stockScreen)),
    ranksEtf: attempt(() => rc.screenRanks(etfScreen)),
    compare: [
      [
        { standing: 1, symbol: "A" },
        { standing: 2, symbol: "B" },
      ],
      [
        { standing: null, symbol: "B" },
        { standing: null, symbol: "A" },
      ],
      [{}, {}],
    ].map(([a, b]) => rc.compareScreenRanks(a, b)),
    ordered: [
      rc.orderedScreenSymbols(null),
      rc.orderedScreenSymbols({ symbols: ["a.us", "", "b.us"] }),
      rc.orderedScreenSymbols({
        ranks: [{ symbol: "x" }, { symbol: "y", standing: 1 }, {}],
      }),
    ],
    discovery: [
      {},
      { buysToday: 12 },
      { buysToday: "11" },
      { deployedPct: 86.25 },
      { deployedPct: 86.2 },
    ].map(rc.buyDiscoveryClosed),
    constants: {
      outcomes: rc.RESEARCH_OUTCOMES,
      states: rc.EVIDENCE_STATES,
      budget: rc.RESEARCH_BUDGET,
      briefing: rc.BRIEFING_IDS,
      etf: rc.ETF_BRIEFING,
      weekend: rc.WEEKEND_READY_PER_MARKET,
      lead: rc.STAGING_LEAD_MINUTES,
    },
  };
}

function lifecycleCases(now) {
  const iso = now.toISOString();
  const ago = (ms) => new Date(now.getTime() - ms).toISOString();
  const base = rc.emptyOpenCase("u1", " aapl.us ", now, {
    status: "DEFERRED",
    closedAt: ago(2 * 3600_000),
    reason: "r",
    remainingQuestions: "nope",
    need: { topic: "x" },
  });
  return {
    empty: base,
    emptyNoPrior: rc.emptyOpenCase("u1", "x.us", now, { status: "REJECTED" }),
    researched: [null, {}, { callsUsed: 1 }, { findings: { a: 1 } }].map(rc.caseWasResearched),
    budget: [
      {},
      { callsUsed: 10, passCount: 2, startedAt: ago(16 * 60_000) },
      { startedAt: ago(7 * 60_000) },
    ].map((doc) => [rc.budgetStatus(doc, now), rc.budgetStatus(doc, now, { sessionOpen: true })]),
    close: [
      attempt(() => rc.closeCase(base, "QUALIFIED", now)),
      attempt(() => rc.closeCase(base, "REJECTED", now, { reason: "bad", need: { t: 1 } })),
      attempt(() => rc.closeCase({ findings: { dcf: { status: "NOT_AVAILABLE" } } }, "ERROR", now)),
      attempt(() =>
        rc.closeCase({ findings: { filingNumbers: { status: "UNREADABLE" } } }, "DEFERRED", now, {
          cooldownMs: 0,
          nextQuestion: "",
          signs: { a: 1 },
        })
      ),
      attempt(() => rc.closeCase(base, "NOPE", now)),
      attempt(() => rc.deferCase({ ...base, reason: "kept" }, now)),
      attempt(() =>
        rc.deferCase(base, now, {
          reason: "x",
          nextQuestion: "q?",
          cooldownMs: 5,
        })
      ),
    ],
    reuse: [
      null,
      { operation: "screen", fetchedAt: ago(1000) },
      { tool: "screen_etfs", fetchedAt: ago(7 * 3600_000) },
      { operation: "screen", fetchedAt: ago(1000), floor: true },
      { state: "FAILED_TRANSIENT" },
      { state: "FAILED_TRANSIENT", attempts: 2 },
      { state: "OBSERVED" },
    ].map((ev) =>
      ev?.floor
        ? rc.shouldReuseEvidence(ev, now, iso)
        : [rc.shouldReuseEvidence(ev, now), rc.shouldReuseEvidence(ev, now, "garbage")]
    ),
    fresh: [rc.screenIsFresh({}, now), rc.screenIsFresh({ fetchedAt: ago(10) }, now, ago(5))],
    merge: [
      rc.mergeFindings(null, null),
      rc.mergeFindings(
        { findings: { a: 1 }, completedOperations: ["deep_dive"] },
        {
          operation: "filing_review",
          state: "UNREADABLE",
          headlines: ["1", "2", "3", "4"],
          riskFlags: [1, 2, 3, 4, 5, 6],
          summary: "s".repeat(300),
          retryAllowed: true,
        }
      ),
      rc.mergeFindings({}, { operation: "peer_comparison", findings: { peerRank: 1 } }),
      rc.mergeFindings({}, { operation: "screen" }),
    ],
    next: [
      rc.selectNextSymbol(
        ["a.us", "b.us", "c.us"],
        new Map([
          ["B.US", new Date(now.getTime() + 1000).toISOString()],
          ["A.US", ago(1000)],
        ]),
        now,
        "a.us"
      ),
      rc.selectNextSymbol(null, new Map(), now),
    ],
    decision: [
      rc.decisionFromCase(
        { symbol: "A", status: "QUALIFIED", evidenceIds: ["e"], closedAt: iso },
        true
      ),
      rc.decisionFromCase({
        symbol: "B",
        status: "REJECTED",
        reason: "r",
        closedAt: iso,
      }),
    ],
  };
}

function walkCases(now) {
  const exclude = new Set(["SAP.XETRA"]);
  const docsOnly = { indexDocs };
  return {
    open: rc.hasOpenStockExchange(now),
    blocks: [
      null,
      { symbol: "AAPL.US" },
      { symbol: "7203.TSE", status: "OPEN" },
      { symbol: "BHP.AU", status: "DEFERRED" },
      { symbol: "ODD.NOPE" },
    ].map((doc) => rc.closedCaseBlocksLiveMarket(doc, now)),
    weekend: [
      rc.weekendReadyQueue(SYMBOLS, now),
      rc.weekendReadyQueue(SYMBOLS, now, 1, { exclude: ["aapl.us"] }),
      rc.weekendReadyQueue(
        ["A.US", "B.US", "C.US", "D.US", "E.TSE", "F.AU", "G.KO", "H.LSE", "I.TO"],
        now,
        2
      ),
    ],
    triageCursor: [rc.triageCursorSymbols({}, now), rc.triageCursorSymbols(triageScreen, now)],
    order: rc.orderSymbolsForTrade(
      ["SAP.XETRA", "AAPL.US", "MSFT.US", "", "7203.TSE", "BHP.AU", "ODD.NOPE"],
      now,
      {
        "MSFT.US": "2026-10-30",
        "sap.xetra": "2026-11-20",
        "7203.TSE": "2026-11-02",
      }
    ),
    first: [
      rc.firstTradableSymbol([], null, now),
      rc.firstTradableSymbol(["ODD.NOPE", "AAPL.US", "SAP.XETRA"], null, now),
    ],
    sweep: rc.openMarketSweep(["AAPL.US", "MSFT.US", "SAP.XETRA", "7203.TSE", "BHP.AU"], now),
    counts: rc.openMarketTriageCounts(triageScreen, ["AAPL.US", "MSFT.US", "005930.KO"], now),
    staged: [
      rc.stagedClosedIndexSymbols(indexDocs, now),
      rc.stagedClosedIndexSymbols(
        [
          ...indexDocs,
          indexDoc("SPYB.US", 9, { assetType: "ETF" }),
          indexDoc("TOPX.TSE", 1, { exchange: "tse" }),
        ],
        now
      ),
      rc.stagedClosedIndexSymbols([], now),
    ],
    stratified: [
      attempt(() => rc.stratifiedWalkSymbols(docsOnly, now, {})),
      attempt(() => rc.stratifiedWalkSymbols(docsOnly, now, { buysToday: 12 })),
      attempt(() =>
        rc.stratifiedWalkSymbols(docsOnly, now, {
          filledExchanges: ["US"],
          exclude: new Set(["AAPL.US"]),
        })
      ),
      attempt(() =>
        rc.stratifiedWalkSymbols(docsOnly, now, {
          filledExchanges: new Set(["US", "XETRA", "LSE", "TSE", "AU"]),
        })
      ),
      attempt(() =>
        rc.stratifiedWalkSymbols(docsOnly, now, {
          filledExchanges: ["LS", "SA", "TA", "JSE", "OL", "CO", "IR", "AS", "BR", "HE", "AU"],
          holdings: [{ sector: "Health", marketValueUsd: 50 }],
          equityUsd: 100,
        })
      ),
      attempt(() =>
        rc.stratifiedWalkSymbols(docsOnly, now, {
          filledExchanges: ["LS", "SA"],
        })
      ),
      attempt(() => rc.stratifiedWalkSymbols(triageRowsScreen, now, {})),
      attempt(() => rc.stratifiedWalkSymbols({}, now, {})),
    ],
    walk: [
      rc.screenWalkSymbols(null, now),
      rc.screenWalkSymbols(SYMBOLS.filter(Boolean), now),
      rc.screenWalkSymbols(stockScreen, now),
      rc.screenWalkSymbols({ ...stockScreen, ranks: rc.screenRanks(stockScreen) }, now, null, {
        exclude: ["msft.us"],
      }),
      rc.screenWalkSymbols(triageScreen, now),
      rc.screenWalkSymbols(triageScreen, now, null, { exclude }),
      rc.screenWalkSymbols(docsOnly, now, null, { exclude }),
      rc.screenWalkSymbols(triageRowsScreen, now),
      rc.screenWalkSymbols({ ...triageScreen, indexDocs }, now, null, {
        exclude: ["AAPL.US"],
      }),
    ],
    session: [
      rc.screenSessionLine(SYMBOLS.filter(Boolean), now),
      rc.screenSessionLine(stockScreen, now),
      rc.screenSessionLine(triageScreen, now),
      rc.screenSessionLine({ symbols: [] }, now),
      rc.screenSessionLine({ symbols: ["ODD.NOPE"] }, now),
      rc.screenSessionLine(null, now),
    ],
    refresh: [
      rc.refreshScreenSummary(
        "Screen matched 3. Percentile order: A 1. Open now: US 2. Research the first open unread name.",
        stockScreen,
        now
      ),
      rc.refreshScreenSummary("", ["AAPL.US"], now),
      rc.refreshScreenSummary(
        "Lead. Quick pass over open markets: US 1. Buy-bar on open markets: 1 ready, 0 out, 0 missing kept. Research AAPL.US first.  Tail .",
        triageScreen,
        now
      ),
    ],
  };
}

function receiptBodyCases(now) {
  const screenEv = {
    ...rc.evidenceFromToolResult("screen_stocks_heatmap", triageScreen),
    fingerprint: "fp-screen",
    tool: "screen_stocks_heatmap",
    symbol: null,
  };
  const deepEv = {
    ...rc.evidenceFromToolResult("get_company_deep_dive", deepDive),
    fingerprint: "fp-deep",
    symbol: "AAPL.US",
  };
  return [
    attempt(() => rc.receiptBody(screenEv, true, now)),
    attempt(() =>
      rc.receiptBody(screenEv, false, now, {
        exclude: new Set(["AAPL.US"]),
        nextAction: "go",
      })
    ),
    attempt(() =>
      rc.receiptBody(
        {
          ...screenEv,
          readySymbols: undefined,
          unreadableSymbols: undefined,
          symbols: ["ODD.NOPE", "TSLA.US", "AAPL.US"],
        },
        false,
        now,
        { exclude: ["aapl.us"] }
      )
    ),
    attempt(() => rc.receiptBody(deepEv, false, now, { omitFindings: true })),
    attempt(() => rc.receiptBody({ ...deepEv, summary: "DCF: OBSERVED. rest" }, false, now)),
    attempt(() => rc.receiptBody({ ...deepEv, summary: null }, false, now)),
    attempt(() => rc.receiptBody({ state: "OBSERVED", operation: "x", symbols: ["a"] }, null, now)),
  ];
}

async function seededStore(now) {
  const store = createMemoryResearchStore();
  await ctl.gateResearchTool(store, {
    name: "screen_stocks_heatmap",
    input: { viewId: "golden" },
    now,
    execute: async () => stockScreen,
  });
  return store;
}

async function controllerCases(now) {
  const out = {};
  out.gate = await attemptAsync(async () => {
    const store = await seededStore(now);
    const steps = [];
    const call = async (name, input, result, error = null) => {
      const res = await ctl.gateResearchTool(store, {
        name,
        input,
        now,
        execute: async () => {
          if (error) throw new Error(error);
          return result;
        },
      });
      steps.push(res);
    };
    await call("get_company_deep_dive", { symbols: ["AAPL.US"] }, deepDive);
    await call("get_company_deep_dive", { symbols: ["AAPL.US"] }, deepDive);
    await call("get_company_deep_dive", { symbols: ["MSFT.US"] }, deepDive);
    await call(
      "get_company_disclosures",
      { symbol: "AAPL.US", publishedAfter: "2026-10-01" },
      filings
    );
    await call("get_metric_peer_evidence", { symbol: "AAPL.US", metric: "M" }, null, "boom");
    await call("get_metric_peer_evidence", { symbol: "AAPL.US", metric: "N" }, null, "timeout");
    await call("search_stocks_and_universe", {}, { rows: [] });
    steps.push(await store.getOpenCase());
    steps.push(
      await ctl.closeOpenResearchCase(store, {
        outcome: "REJECTED",
        reason: "MSFT.US is better",
        now,
      })
    );
    steps.push(
      await ctl.closeOpenResearchCase(store, {
        outcome: "REJECTED",
        reason: "AAPL.US fails the DCF bar; gaps noted",
        now,
      })
    );
    steps.push(
      await ctl.closeOpenResearchCase(store, {
        outcome: "REJECTED",
        reason: "x",
        now,
      })
    );
    await call("get_company_deep_dive", { symbols: ["AAPL.US"] }, deepDive);
    steps.push(await store.listDecisions());
    return steps;
  });
  out.budget = await attemptAsync(async () => {
    const store = await seededStore(now);
    await store.claimSymbol("AAPL.US", now);
    const open = await store.getOpenCase();
    await store.saveCase({
      ...open,
      callsUsed: 10,
      findings: { a: { value: 1 } },
    });
    return ctl.gateResearchTool(store, {
      name: "get_company_deep_dive",
      input: { symbols: ["AAPL.US"] },
      now,
      execute: async () => deepDive,
    });
  });
  out.begin = await attemptAsync(async () => {
    const store = await seededStore(now);
    const first = await ctl.beginResearchPass(store, now, true, {
      skipSymbols: ["msft.us"],
    });
    const again = await ctl.beginResearchPass(store, now, true);
    const open = await store.getOpenCase();
    if (open) await store.saveCase({ ...open, callsUsed: 1, passCount: 2 });
    const used = await ctl.beginResearchPass(store, now, false);
    const keep = await ctl.beginResearchPass(store, now, false, {
      untilStop: true,
      skipSymbols: [],
    });
    return { first, again, used, keep, cursor: await store.getCursor() };
  });
  out.finish = await attemptAsync(async () => {
    const store = await seededStore(now);
    const none = await ctl.finishResearchPass(store, { now });
    await store.claimSymbol("AAPL.US", now);
    const unresearchedNoLimit = await ctl.finishResearchPass(store, { now });
    const unresearched = await ctl.finishResearchPass(store, {
      now,
      stepLimit: true,
    });
    await store.claimSymbol("TSLA.US", now);
    const open = await store.getOpenCase();
    await store.saveCase({ ...open, callsUsed: 2 });
    const notExhausted = await ctl.finishResearchPass(store, { now });
    const step = await ctl.finishResearchPass(store, { now, stepLimit: true });
    await store.claimSymbol("SAP.XETRA", now);
    const sap = await store.getOpenCase();
    await store.saveCase({ ...sap, callsUsed: 10 });
    const calls = await ctl.finishResearchPass(store, { now, reason: null });
    return {
      none,
      unresearchedNoLimit,
      unresearched,
      notExhausted,
      step,
      calls,
    };
  });
  out.next = await attemptAsync(async () => {
    const store = await seededStore(now);
    return [
      await ctl.nextFreshSymbol(store, { now }),
      await ctl.nextFreshSymbol(store, {
        now,
        skip: ["aapl.us", "msft.us"],
        slotExclude: ["SAP.XETRA"],
      }),
      await ctl.recordEndedPass(store, {
        fingerprint: "fp",
        excludeSymbol: "AAPL.US",
        now,
      }),
      await store.getCursor(),
      await ctl.nextFreshSymbol({}, { now }),
    ];
  });
  out.release = await attemptAsync(async () => {
    const store = await seededStore(now);
    await store.claimSymbol("7203.TSE", now);
    return [
      await ctl.releaseClosedVenueForLiveMarket(null, now),
      await ctl.releaseClosedVenueForLiveMarket(store, now),
      await store.getOpenCase(),
    ];
  });
  out.rejects = await attemptAsync(async () => {
    const store = createMemoryResearchStore();
    const closedSeen = [];
    await ctl.gateResearchTool(store, {
      name: "screen_stocks_heatmap",
      input: { viewId: "rejects" },
      now,
      pass: {
        onCaseClosed: async (doc) => {
          closedSeen.push(doc.symbol);
          throw new Error("ignored");
        },
      },
      execute: async () => triageScreen,
    });
    return { closedSeen, decisions: await store.listDecisions() };
  });
  return out;
}

export async function runGoldenCases() {
  const out = {
    fingerprints: fingerprintCases(),
    predicates: predicateCases(),
  };
  for (const [label, now] of Object.entries(CLOCKS)) {
    out[label] = {
      evidence: evidenceCases(now),
      receipts: receiptCases(now),
      lifecycle: lifecycleCases(now),
      walk: attempt(() => walkCases(now)),
      receiptBody: receiptBodyCases(now),
      controller: await controllerCases(now),
    };
  }
  return out;
}
