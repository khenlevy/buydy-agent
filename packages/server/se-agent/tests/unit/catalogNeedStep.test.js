import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { researchStep } from "../../src/research/researchStep.js";

const NOW = new Date("2026-11-20T17:00:00.000Z");

function ready(extra = {}) {
  return {
    symbol: "AAA.US",
    status: "OPEN",
    completedOperations: ["deep_dive", "filing_review", "peer_comparison"],
    findings: {
      dcf: { value: 0.8, sourceAsOf: "2026-11-20T12:00:00.000Z" },
      filingNumbers: { status: "READ" },
    },
    pendingCatalogNeed: {
      topic: "nonexistent_xyz",
      fact: "a feed we do not have",
    },
    ...extra,
  };
}

describe("catalog need step", () => {
  it("lets a news shock and a stale price preempt the catalog need", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-need-"));
    const shock = researchStep(
      ready({
        findings: {
          postSnapshotDisclosures: { count: 2 },
          filingNumbers: { status: "READ" },
        },
      }),
      NOW,
      { problemsDir: dir }
    );
    assert.equal(shock.step, "filings");
    assert.equal(shock.tool, "get_company_disclosures");
    assert.equal(shock.clearCatalogNeed, undefined);

    const stale = researchStep(
      ready({
        findings: {
          dcf: { value: 0.8, sourceAsOf: "2026-11-01T00:00:00.000Z" },
          filingNumbers: { status: "READ" },
        },
      }),
      NOW,
      { problemsDir: dir }
    );
    assert.equal(stale.step, "deep_dive");
    assert.equal(fs.existsSync(path.join(dir, "decision-problems.json")), false);
  });

  it("writes one catalog miss and increments seen", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-need-"));
    const first = researchStep(ready(), NOW, { problemsDir: dir });
    const second = researchStep(ready(), NOW, { problemsDir: dir });
    assert.equal(first.step, "close");
    assert.equal(second.clearCatalogNeed, true);
    const problems = JSON.parse(
      fs.readFileSync(path.join(dir, "decision-problems.json"), "utf8")
    ).problems;
    assert.equal(problems.length, 1);
    assert.equal(problems[0].id, "catalog:read:nonexistent_xyz");
    assert.equal(problems[0].kind, "absent");
    assert.equal(problems[0].path, "api.catalog");
    assert.equal(problems[0].reasonCode, "CATALOG_MISS");
    assert.equal(problems[0].seen, 2);
  });

  it("does not file a topic the ledger has accepted", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-need-"));
    const ledger = path.join(dir, "ledger.json");
    fs.writeFileSync(
      ledger,
      JSON.stringify({
        cohorts: [{ topic: "nonexistent_xyz", status: "accepted" }],
      })
    );
    const step = researchStep(ready(), NOW, { problemsDir: dir, ledgerPath: ledger });
    assert.equal(step.step, "close");
    assert.equal(step.clearCatalogNeed, true);
    assert.equal(fs.existsSync(path.join(dir, "decision-problems.json")), false);
  });

  it("closes when the mapped tool was already completed", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-need-"));
    const step = researchStep(
      ready({
        pendingCatalogNeed: { topic: "disclosures", fact: "read the filing" },
      }),
      NOW,
      { problemsDir: dir }
    );
    assert.equal(step.step, "close");
    assert.equal(step.clearCatalogNeed, true);
    assert.equal(fs.existsSync(path.join(dir, "decision-problems.json")), false);
  });
});
