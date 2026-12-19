import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ETF_LABEL_DEFINITIONS } from "../../src/labels/etfLabelDefinitions.js";
import {
  ETF_HEATMAP_BACKGROUND_BATCH_SIZE,
  buildEtfHeatmapLabelLoadPlan,
} from "../../src/metrics/etfHeatmapLabelLoadPlan.js";
import { ETF_HEATMAP_DEFAULT_LABEL_IDS } from "../../src/metrics/etfHeatmapMetrics.js";

describe("etfHeatmapLabelLoadPlan", () => {
  it("prioritizes the six default heatmap labels", () => {
    const plan = buildEtfHeatmapLabelLoadPlan();
    assert.deepEqual(plan.priorityLabelIds, [...ETF_HEATMAP_DEFAULT_LABEL_IDS]);
    assert.equal(plan.priorityLabels.length, 6);
  });

  it("covers every catalog label exactly once after priority", () => {
    const plan = buildEtfHeatmapLabelLoadPlan({ backgroundBatchSize: 25 });
    const seen = new Set(plan.priorityLabelIds);

    for (const batch of plan.batches) {
      for (const id of batch.labelIds) {
        assert.ok(!seen.has(id), `duplicate label id in plan: ${id}`);
        seen.add(id);
      }
    }

    assert.equal(seen.size, ETF_LABEL_DEFINITIONS.length);
    assert.deepEqual(plan.orderedLabelIds, [...seen]);
  });

  it("places featured labels before catalog chunks", () => {
    const plan = buildEtfHeatmapLabelLoadPlan();
    assert.ok(plan.batches.length > 0);
    assert.equal(plan.batches[0].id, "featured");
    assert.ok(plan.batches[0].labelIds.length > 0);
  });

  it("chunks remaining catalog labels by batch size", () => {
    const plan = buildEtfHeatmapLabelLoadPlan({
      backgroundBatchSize: ETF_HEATMAP_BACKGROUND_BATCH_SIZE,
    });
    const catalogBatches = plan.batches.filter((batch) => batch.id.startsWith("catalog-"));
    for (const batch of catalogBatches.slice(0, -1)) {
      assert.equal(batch.labelIds.length, ETF_HEATMAP_BACKGROUND_BATCH_SIZE);
    }
  });
});
