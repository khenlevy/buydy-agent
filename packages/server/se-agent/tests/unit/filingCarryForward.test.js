import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  closeCase,
  evidenceFromToolResult,
  formatCaseReceipt,
  mergeFindings,
} from "../../src/research/researchCase.js";
import { createMemoryResearchStore } from "../../src/research/researchStore.js";

const NOW = new Date("2026-11-20T17:00:00.000Z");

describe("filing carry forward", () => {
  it("keeps filing headlines, flags, and a clipped summary on the close receipt", () => {
    const titles = ["Guidance cut ", "Quarterly update ", "Balance sheet "].map((prefix) =>
      prefix.repeat(20)
    );
    const evidence = evidenceFromToolResult("get_company_disclosures", {
      items: [
        {
          title: "Older note",
          publishedAt: "2026-11-20T00:00:00.000Z",
          classification: "earnings",
          reasonCode: "parse_failed",
          fundamentals: { revenue: 1 },
        },
        {
          title: titles[0],
          publishedAt: "2026-11-27T00:00:00.000Z",
          fundamentals: { revenue: 2 },
        },
        {
          title: titles[1],
          publishedAt: "2026-11-28T12:00:00.000Z",
          fundamentals: { revenue: 3 },
        },
        {
          title: titles[2],
          publishedAt: "2026-11-26T00:00:00.000Z",
          fundamentals: { revenue: 4 },
        },
      ],
    });
    const merged = mergeFindings({ findings: {} }, evidence);
    const filing = merged.findings.filingNumbers;
    assert.equal(filing.status, "OBSERVED");
    assert.ok(filing.headlines.length <= 3);
    assert.ok(filing.headlines[0].startsWith("Quarterly update"));
    assert.ok(filing.riskFlags.includes("parse_failed"));
    assert.ok(filing.summary.length <= 240);
    assert.equal(filing.summary.length, 240);
    const receipt = formatCaseReceipt(
      { symbol: "AAA.US", status: "OPEN", findings: merged.findings },
      NOW
    );
    assert.match(receipt, /FILINGS_CHECK: OBSERVED \(2026-11-28\)/);
    assert.match(receipt, /Flags: parse_failed/);
    assert.match(receipt, /Summary:/);
  });

  it("reopens a deferred symbol with the prior question and empty findings", async () => {
    const store = createMemoryResearchStore();
    const opened = await store.claimSymbol("AAA.US", NOW, false);
    await store.closeCase(
      closeCase(opened.case, "DEFERRED", NOW, {
        reason: "cash conversion was missing",
        nextQuestion: "Is cash conversion stored now?",
      })
    );
    const later = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
    const again = await store.claimSymbol("AAA.US", later, false);
    assert.equal(again.ok, true);
    assert.equal(again.case.priorContext.priorStatus, "DEFERRED");
    assert.equal(again.case.priorContext.reason, "cash conversion was missing");
    assert.equal(again.case.priorContext.remainingQuestions[0], "Is cash conversion stored now?");
    assert.deepEqual(again.case.findings, {});
    const receipt = formatCaseReceipt(again.case, later);
    assert.match(receipt, /PRIOR_DEFERRED \(25h ago\)/);
    assert.match(receipt, /cash conversion was missing/);
    assert.match(receipt, /Open Question: Is cash conversion stored now\?/);
  });
});
