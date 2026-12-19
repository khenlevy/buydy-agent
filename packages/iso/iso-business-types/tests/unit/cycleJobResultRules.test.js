import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CYCLE_JOB_OUTCOME,
  buildEmptyLargeCapResult,
  buildEmptyPercentileResult,
  cycleJobNeedsRerun,
  deriveCycleJobStatus,
  isCycleWorkflowComplete,
  isDegradedCycleJobResult,
  isEmptyLargeCapResult,
  isEmptyPercentileResult,
  normalizeCycleJobResult,
} from "../../src/cycleJobResult.js";

const degraded = (name, result) => isDegradedCycleJobResult(name, result);

describe("cycleJobResult — explicit outcome and bad input", () => {
  it("trusts an explicit outcome and ignores non-objects", () => {
    assert.equal(degraded("x", { outcome: "degraded", updated: 9 }), true);
    assert.equal(degraded("x", { outcome: "success", processed: 3, failed: 3 }), false);
    assert.equal(degraded("x", null), false);
    assert.equal(degraded("x", "done"), false);
  });

  it("falls back to the generic rule for prototype-like job names", () => {
    assert.equal(degraded("toString", { processed: 2, failed: 1, updated: 0 }), true);
    assert.equal(degraded("constructor", { processed: 2, updated: 2 }), false);
  });
});

describe("cycleJobResult — empty universes", () => {
  it("detects an empty large-cap and percentile universe by message", () => {
    const largeCap = { processed: 0, totalLargeCaps: 0, message: "No large cap stocks to process" };
    assert.equal(isEmptyLargeCapResult(largeCap), true);
    assert.equal(degraded("syncMetricsLargeCap", largeCap), true);
    assert.equal(degraded("syncIndexes", largeCap), false);

    const pct = { processed: 0, message: "No industrys to process" };
    assert.equal(isEmptyPercentileResult(pct), true);
    assert.equal(degraded("syncIndustryPercentiles", pct), true);
    assert.equal(degraded("syncMetricsLargeCap", pct), false);
  });

  it("builds degraded empty results", () => {
    assert.deepEqual(buildEmptyLargeCapResult({ diagnostics: { reason: "r" } }), {
      success: true,
      outcome: "degraded",
      message: "No large cap stocks to process",
      processed: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      totalStocks: 0,
      reason: "r",
    });
    assert.equal(buildEmptyPercentileResult("sector").message, "No sectors to process");
  });
});

describe("cycleJobResult — per-job rules", () => {
  it("ETF fundamentals: degraded only when every attempt failed", () => {
    assert.equal(degraded("syncEtfCatalogFundamentals", { catalogCount: 5, failedCount: 5 }), true);
    assert.equal(
      degraded("syncEtfCatalogFundamentals", { total: 5, failedCount: 4, skippedCount: 1 }),
      false
    );
  });

  it("ETF price/derived/bank: degraded when everything was skipped", () => {
    for (const name of [
      "syncEtfCatalogPriceMetrics",
      "syncEtfCatalogDerivedMetrics",
      "syncEtfMetricBank",
    ]) {
      assert.equal(degraded(name, { processed: 4, skipped: 4 }), true, name);
      assert.equal(degraded(name, { processed: 4, failed: 4 }), false, name);
    }
  });

  it("ETF label percentiles: degraded when nothing was written", () => {
    assert.equal(degraded("syncEtfLabelPercentiles", { processed: 3 }), true);
    assert.equal(
      degraded("syncEtfLabelPercentiles", { processed: 3, percentilesWritten: 1 }),
      false
    );
  });

  it("valuation large cap: degraded on an empty universe without message", () => {
    assert.equal(degraded("syncMetricsValuationLargeCap", { processed: 0, totalStocks: 0 }), true);
    assert.equal(degraded("syncMetricsValuationLargeCap", { processed: 2, failed: 2 }), false);
  });

  it("findAndMarkLargeCapStocks: an all-skipped run is not degraded", () => {
    assert.equal(degraded("findAndMarkLargeCapStocks", { total: 0, skipped: 3 }), false);
    assert.equal(degraded("findAndMarkLargeCapStocks", { totalStocks: 0 }), true);
    assert.equal(degraded("findAndMarkLargeCapStocks", { total: 9 }), false);
  });

  it("disclosure fundamentals and indexes", () => {
    assert.equal(degraded("syncDisclosureFundamentals", { errors: 1 }), true);
    assert.equal(degraded("syncDisclosureFundamentals", { processed: 3, skipped: 3 }), false);
    assert.equal(degraded("syncIndexes", { failed: 1, updated: 0 }), true);
    assert.equal(degraded("syncIndexes", { failed: 1, updated: 1 }), false);
  });

  it("generic jobs: failures without writes or all skipped", () => {
    assert.equal(degraded("syncFundamentalsLargeCap", { processed: 2, failed: 1 }), true);
    assert.equal(degraded("syncFundamentalsLargeCap", { processed: 2, skipped: 2 }), true);
    assert.equal(
      degraded("syncFundamentalsLargeCap", { processed: 2, updated: 1, failed: 1 }),
      false
    );
    assert.equal(degraded("syncFundamentalsLargeCap", {}), false);
  });
});

describe("cycleJobResult — status and workflow", () => {
  const bad = { status: "completed", result: { processed: 1, failed: 1 } };

  it("derives needs_rerun and normalizes outcome", () => {
    assert.equal(cycleJobNeedsRerun("syncIndexes", { status: "running", result: {} }), false);
    assert.equal(deriveCycleJobStatus({ ...bad, name: "syncMetricsLargeCap" }), "needs_rerun");
    assert.equal(deriveCycleJobStatus(null), "pending");
    assert.equal(deriveCycleJobStatus({}), "pending");
    assert.equal(
      normalizeCycleJobResult("syncMetricsLargeCap", bad.result).outcome,
      CYCLE_JOB_OUTCOME.DEGRADED
    );
  });

  it("a workflow is complete only when active jobs finished usefully", () => {
    const workflow = [
      { functionName: "a" },
      { functionName: "b" },
      { functionName: "c", skipped: true },
    ];
    const ok = { status: "completed", result: { processed: 1, updated: 1 } };
    assert.equal(
      isCycleWorkflowComplete(workflow, [
        { name: "a", ...ok },
        { name: "b", status: "skipped" },
      ]),
      true
    );
    assert.equal(
      isCycleWorkflowComplete(workflow, [
        { name: "a", ...ok },
        { name: "b", ...bad },
      ]),
      false
    );
    assert.equal(isCycleWorkflowComplete(workflow, [{ name: "a", ...ok }]), false);
  });
});
