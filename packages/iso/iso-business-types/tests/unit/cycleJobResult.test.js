import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isDegradedCycleJobResult,
  normalizeCycleJobResult,
  CYCLE_JOB_OUTCOME,
} from "../../src/cycleJobResult.js";

describe("cycleJobResult — syncDividendsLargeCap", () => {
  it("does not mark degraded when dividends succeeded with some skips and failures", () => {
    const result = {
      success: true,
      totalStocks: 3600,
      processed: 120,
      updated: 120,
      skipped: 3440,
      failed: 40,
    };

    assert.equal(isDegradedCycleJobResult("syncDividendsLargeCap", result), false);
    assert.equal(
      normalizeCycleJobResult("syncDividendsLargeCap", result).outcome,
      undefined,
    );
  });

  it("does not mark degraded when ETF derived metrics all skipped fresh", () => {
    const result = {
      success: true,
      outcome: CYCLE_JOB_OUTCOME.SUCCESS,
      processed: 5888,
      updated: 0,
      skipped: 5888,
      failed: 0,
      catalogCount: 5888,
    };

    assert.equal(
      isDegradedCycleJobResult("syncEtfCatalogDerivedMetrics", result),
      false,
    );
    assert.equal(
      normalizeCycleJobResult("syncEtfCatalogDerivedMetrics", result).outcome,
      CYCLE_JOB_OUTCOME.SUCCESS,
    );
  });

  it("marks degraded for empty large-cap universe", () => {
    const result = {
      success: true,
      totalStocks: 0,
      processed: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      message: "No large cap stocks to process",
    };

    assert.equal(
      normalizeCycleJobResult("syncDividendsLargeCap", result).outcome,
      CYCLE_JOB_OUTCOME.DEGRADED,
    );
  });
});
