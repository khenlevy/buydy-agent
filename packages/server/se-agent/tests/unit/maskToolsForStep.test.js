import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { maskToolsForStep } from "../../src/research/maskToolsForStep.js";

const tools = [
  { name: "get_company_deep_dive" },
  { name: "get_company_disclosures" },
  { name: "get_metric_peer_evidence" },
  { name: "place_limit_order" },
  { name: "preview_limit_order" },
  { name: "screen_stocks_heatmap" },
  { name: "close_research_case" },
];

describe("maskToolsForStep", () => {
  it("leaves only the filings tool on a filings step", () => {
    const masked = maskToolsForStep(tools, {
      step: "filings",
      completedOperations: ["deep_dive"],
      ibkrReady: true,
      haltActive: false,
      marketClosed: false,
    });
    assert.deepEqual(masked.map((tool) => tool.name), [
      "get_company_disclosures",
      "close_research_case",
    ]);
  });

  it("drops the filing tool after one receipt and the peer tool after one check", () => {
    const filed = maskToolsForStep(tools, {
      step: "filings",
      completedOperations: ["filing_review"],
    });
    assert.equal(filed.some((tool) => tool.name === "get_company_disclosures"), false);
    const peered = maskToolsForStep(tools, {
      step: "peer",
      completedOperations: ["peer_comparison"],
    });
    assert.equal(peered.some((tool) => tool.name === "get_metric_peer_evidence"), false);
    assert.deepEqual(peered.map((tool) => tool.name), ["close_research_case"]);
  });

  it("masks empty step to screen and deep-dive redirect tools only", () => {
    const masked = maskToolsForStep(tools, {
      step: "",
      marketClosed: true,
      ibkrReady: true,
      haltActive: false,
    });
    assert.deepEqual(masked.map((tool) => tool.name), [
      "get_company_deep_dive",
      "screen_stocks_heatmap",
    ]);
  });

  it("sends no tools on the close step", () => {
    const masked = maskToolsForStep(tools, { step: "close", ibkrReady: true });
    assert.deepEqual(masked, []);
  });
});
