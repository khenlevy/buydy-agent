import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildStockOpportunity } from "@buydy/iso-business-types";
import { hydrateCaseFromIndex } from "../../src/research/indexHydration.js";
import { researchStep } from "../../src/research/researchStep.js";

const NOW = new Date("2026-11-21T12:00:00.000Z");
const FRESH = "2026-11-20T12:00:00.000Z";

const DUEL = {
  "valuationDCF.upsidePct": 0.8,
  "valuationLynch.upsidePct": 0.6,
  EvToEbitdaCurrent: 0.7,
  NetDebtToEBITDACurrent: 0.5,
  DebtToEquityCurrent: 0.4,
  PriceToEarningsCurrent: 0.3,
};

function emptyCase() {
  return {
    symbol: "AAA.US",
    status: "OPEN",
    findings: {},
    completedOperations: [],
    callsUsed: 0,
  };
}

function indexRow(extra = {}, metrics = {}) {
  return buildStockOpportunity({
    symbol: "AAA.US",
    exchange: "US",
    sector: "Technology",
    industry: "Software",
    asOf: FRESH,
    sectorPct: DUEL,
    industryPct: DUEL,
    metrics: {
      valuationDCF: { quality: "HIGH", upsidePct: 0.6 },
      valuationLynch: { upsidePct: 0.2 },
      CashROECurrent: 0.12,
      CfoToNetIncomeCurrent: 1.1,
      FCFConversionCurrent: 0.8,
      EarningsMissTrap: false,
      PriceChange1W: -0.02,
      ...metrics,
    },
    ...extra,
  });
}

function withCount(caseDoc, count) {
  return {
    ...caseDoc,
    findings: {
      ...caseDoc.findings,
      postSnapshotDisclosures: { count, asOf: FRESH },
    },
  };
}

describe("hydrateCaseFromIndex", () => {
  it("opens a fresh complete name on filings, and a contagion name on close", () => {
    const filings = researchStep(
      withCount(hydrateCaseFromIndex(emptyCase(), indexRow(), NOW), 1),
      NOW
    );
    assert.equal(filings.step, "filings");
    assert.equal(filings.tool, "get_company_disclosures");
    assert.equal(filings.input.publishedAfter, FRESH);
    assert.notEqual(filings.step, "deep_dive");
    assert.notEqual(filings.step, "peer");

    const contagion = researchStep(
      withCount(
        hydrateCaseFromIndex(emptyCase(), indexRow({}, { PriceChange1W: -0.08 }), NOW),
        0
      ),
      NOW
    );
    assert.equal(contagion.step, "close");
  });

  it("stays on deep dive when the stamp is older than 72h or a cash ratio is missing", () => {
    const stale = hydrateCaseFromIndex(emptyCase(), indexRow({ asOf: "2026-11-01T00:00:00.000Z" }), NOW);
    assert.equal(stale.findings.indexHydrated, undefined);
    assert.equal(researchStep(stale, NOW).step, "deep_dive");

    const missingCash = hydrateCaseFromIndex(emptyCase(), indexRow({}, { CashROECurrent: null }), NOW);
    assert.equal(researchStep(missingCash, NOW).step, "deep_dive");

    const missingDuel = hydrateCaseFromIndex(
      emptyCase(),
      indexRow({ sectorPct: { "valuationDCF.upsidePct": 0.8 }, industryPct: {} }),
      NOW
    );
    assert.equal(researchStep(missingDuel, NOW).step, "deep_dive");
  });
});
