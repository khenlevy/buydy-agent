import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buyCaseGate } from "../../src/decisions/buyCaseGate.js";
import { maskToolsForStep } from "../../src/research/maskToolsForStep.js";
import { formatCaseReceipt } from "../../src/research/researchCase.js";
import { researchStep } from "../../src/research/researchStep.js";

const asOf = "2026-11-18T00:00:00.000Z";

function shockFindings(count) {
  return {
    dcf: { status: "OBSERVED", quality: "HIGH", value: 0.8 },
    ValuationDCF_Upside: { status: "OBSERVED", value: 0.8 },
    CashROECurrent: { status: "OBSERVED", value: 0.1 },
    CfoToNetIncomeCurrent: { status: "OBSERVED", value: 1.2 },
    FCFConversionCurrent: { status: "OBSERVED", value: 0.8 },
    cashQuality: {
      status: "OBSERVED",
      quality: "HIGH",
      cashRoe: 0.1,
      cfoToNetIncome: 1.2,
      fcfConversion: 0.8,
      reasonCode: null,
      observedAt: asOf,
    },
    PriceChange1W: { status: "OBSERVED", value: -0.112 },
    Shock1WAtr: { status: "OBSERVED", value: -3.8 },
    sectorMedian1w: { status: "OBSERVED", value: -0.074 },
    LastEpsSurprisePct: { status: "OBSERVED", value: 0.04 },
    CapexToOcf: { status: "OBSERVED", value: 0.2 },
    AnalystTargetUpside: { status: "OBSERVED", value: 0.3 },
    metricsAsOf: asOf,
    postSnapshotDisclosures: { count, asOf },
  };
}

describe("plunge regime", () => {
  it("prints unannounced contagion and does not ask for a filing", () => {
    const findings = shockFindings(0);
    const receipt = formatCaseReceipt({
      symbol: "LEAD.US",
      status: "OPEN",
      findings,
      completedOperations: ["deep_dive"],
    });
    assert.match(receipt, /PLUNGE_REGIME: UNANNOUNCED_SECTOR_CONTAGION/);
    assert.match(receipt, /1W=-11\.2%/);
    assert.match(receipt, /-3\.8x ATR/);
    assert.match(receipt, /LastEpsSurprisePct: 0\.04 \|/);
    assert.match(receipt, /CapexToOcf: 0\.2 \|/);
    assert.match(receipt, /AnalystTargetUpside: 0\.3 \|/);
    const step = researchStep({
      symbol: "LEAD.US",
      status: "OPEN",
      findings,
      completedOperations: ["deep_dive"],
    });
    assert.notEqual(step.tool, "get_company_disclosures");
  });

  it("blocks a qualified close until the post-snapshot filing is read", () => {
    const findings = shockFindings(2);
    const receipt = formatCaseReceipt({ symbol: "LEAD.US", status: "OPEN", findings });
    assert.match(
      receipt,
      /PLUNGE_REGIME: POST_SNAPSHOT_NEWS_SHOCK \(2 disclosures published AFTER metrics\.asOf/
    );
    const open = {
      symbol: "LEAD.US",
      status: "OPEN",
      findings,
      completedOperations: ["deep_dive"],
    };
    const step = researchStep(open);
    assert.equal(step.tool, "get_company_disclosures");
    assert.equal(step.input.publishedAfter, asOf);
    const masked = maskToolsForStep(
      [
        { name: "get_company_deep_dive" },
        { name: "get_company_disclosures" },
        { name: "close_research_case" },
      ],
      { step: step.step, newsShock: true, postSnapshotRead: false }
    );
    assert.deepEqual(
      masked.map((tool) => tool.name),
      ["get_company_disclosures"]
    );
    assert.equal(buyCaseGate("LEAD.US", findings).newsShock, true);
    assert.equal(
      buyCaseGate("LEAD.US", {
        ...findings,
        postSnapshotFiling: { read: true, publishedAfter: asOf },
      }).newsShock,
      undefined
    );
  });

  it("requires a filing read for an earnings miss before a qualified close", () => {
    const findings = {
      ...shockFindings(0),
      PriceChange1W: { status: "OBSERVED", value: 0.01 },
      EarningsMissTrap: { value: true },
    };
    const receipt = formatCaseReceipt({ symbol: "MISS.US", status: "OPEN", findings });
    assert.match(receipt, /NEWS_SHOCK_GATE: REQUIRED/);
    const step = researchStep({
      symbol: "MISS.US",
      status: "OPEN",
      findings,
      completedOperations: ["deep_dive"],
    });
    assert.equal(step.step, "filings");
    assert.equal(step.tool, "get_company_disclosures");
    assert.equal(step.newsShock, true);
    assert.equal(step.input.publishedAfter, asOf);
    assert.equal(buyCaseGate("MISS.US", findings).refuse, true);
    assert.equal(buyCaseGate("MISS.US", findings).newsShock, true);
    assert.equal(
      buyCaseGate("MISS.US", {
        ...findings,
        postSnapshotFiling: { read: true, publishedAfter: asOf },
      }).newsShock,
      undefined
    );
  });
});
