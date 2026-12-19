import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatResearchPass } from "../../src/research/formatResearchPass.js";
import { seatCase } from "../../src/journal/opportunitySlate.js";
import {
  formatCaseReceipt,
  isWithheldStaleReading,
} from "../../src/research/researchCase.js";

describe("research pass", () => {
  it("writes the expired-screen receipt in one place", () => {
    const pass = formatResearchPass({});
    assert.equal(pass.screenExpired, true);
    assert.equal(pass.text.includes("The previous screen expired"), false);
    assert.deepEqual(pass.resumeFingerprints, []);
  });

  it("lists seat names early and holds the scored comparison until close", () => {
    const board = [
      {
        symbol: "BBB.US",
        type: "stock",
        dcfQuality: "HIGH",
        industry: "Software",
        signs: {
          ValuationDCF_Upside: 0.8,
          CashROECurrent: 0.12,
          CfoToNetIncomeCurrent: 1.2,
          FCFConversionCurrent: 0.9,
          "sector:ValuationDCF_Upside": 0.4,
        },
        score: 1,
        oneLiner: "Board seat",
      },
      ...["CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US", "III.US"].map((symbol) => ({
        symbol,
        type: "stock",
        dcfQuality: "HIGH",
        industry: "Software",
        signs: {
          ValuationDCF_Upside: 0.7,
          CashROECurrent: 0.1,
          CfoToNetIncomeCurrent: 1,
          FCFConversionCurrent: 0.8,
          "sector:ValuationDCF_Upside": 0.8,
        },
        score: 20,
        oneLiner: "Stronger seat",
      })),
    ];
    const early = formatResearchPass(
      {
        case: {
          symbol: "AAA.US",
          status: "OPEN",
          findings: {
            dcf: { status: "OBSERVED", value: 1.1, quality: "HIGH" },
            CashROECurrent: { status: "OBSERVED", value: 0.15 },
            CfoToNetIncomeCurrent: { status: "OBSERVED", value: 1.4 },
            FCFConversionCurrent: { status: "OBSERVED", value: 1.1 },
          },
          completedOperations: ["deep_dive"],
        },
      },
      board
    );
    assert.equal(/Table seats|SEATS \(names only/.test(early.text), false);
    assert.match(early.text, /get_company_disclosures/);
    assert.equal(/Compare with BBB\.US/.test(early.text), false);
    assert.equal(early.comparison, "");
    assert.equal(/ahead by|behind by/.test(early.text), false);

    const ready = formatResearchPass(
      {
        case: {
          symbol: "AAA.US",
          status: "OPEN",
          findings: {
            dcf: { status: "OBSERVED", value: 1.1, quality: "HIGH" },
            CashROECurrent: { status: "OBSERVED", value: 0.15 },
            CfoToNetIncomeCurrent: { status: "OBSERVED", value: 1.4 },
            FCFConversionCurrent: { status: "OBSERVED", value: 1.1 },
            filingNumbers: { status: "OBSERVED" },
            peerComparison: { status: "OBSERVED" },
          },
          completedOperations: ["deep_dive", "filing_review", "peer_comparison"],
        },
      },
      board
    );
    assert.match(ready.comparison, /BOARD DUEL vs BBB\.US/);
    assert.equal(/BOARD DUEL/.test(early.comparison), false);
    assert.equal(/BOARD DUEL/.test(ready.text), false);
  });

  it("prints reading age and withholds dated price-linked readings older than 72h", () => {
    const now = new Date("2026-11-20T12:00:00.000Z");
    const fresh = {
      status: "OBSERVED",
      value: 0.14,
      observedAt: "2026-11-20T09:00:00.000Z",
      sourceAsOf: "2026-11-19T12:00:00.000Z",
    };
    const stale = {
      status: "OBSERVED",
      value: 1.2,
      observedAt: "2026-11-10T12:00:00.000Z",
      sourceAsOf: "2026-11-10T12:00:00.000Z",
    };
    assert.equal(isWithheldStaleReading(fresh, "PriceToEarningsCurrent", now), false);
    assert.equal(isWithheldStaleReading(stale, "ValuationDCF_Upside", now), true);

    const receipt = formatCaseReceipt(
      {
        symbol: "AAA.US",
        status: "OPEN",
        findings: {
          dcf: { ...stale, quality: "HIGH" },
          ValuationDCF_Upside: stale,
          PriceToEarningsCurrent: fresh,
          CashROECurrent: { status: "OBSERVED", value: 0.1, observedAt: "2026-11-20T09:00:00.000Z" },
        },
        completedOperations: ["deep_dive", "filing_review", "peer_comparison"],
      },
      now
    );
    assert.match(receipt, /PriceToEarningsCurrent: 0\.14 \|/);
    assert.match(receipt, /ValuationDCF_Upside: STALE/);
    assert.match(receipt, /\(source 24h ago\)/);
    assert.match(receipt, /DCF_CHECK: FAIL/);
    assert.match(receipt, /Price-linked readings with a source older than 72h are withheld/);
    assert.match(receipt, /get_company_deep_dive/);
    assert.equal(/upside=120%/.test(receipt), false);
  });

  it("does not seat a case that has not been read", () => {
    const seated = seatCase(
      { symbol: "AAA.US", status: "OPEN", completedOperations: [] },
      [{ symbol: "BBB.US" }],
      []
    );
    assert.equal(seated.changed, false);
    assert.equal(seated.opportunities.length, 1);
  });

  it("does not add a rejection that was never seated", () => {
    const seated = seatCase(
      { symbol: "AAA.US", status: "REJECTED" },
      [{ symbol: "BBB.US" }],
      [],
      { mode: "close" }
    );
    assert.equal(seated.changed, false);
    assert.equal(seated.opportunities[0].symbol, "BBB.US");
  });
});
