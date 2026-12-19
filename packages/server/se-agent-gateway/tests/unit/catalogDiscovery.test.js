import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  discoverCatalog,
  isKnownMetricTopic,
  resolveTraderTool,
} from "../../src/catalog.js";

describe("strict catalog discovery", () => {
  it("does not fall back to the full route list on a miss", () => {
    const found = discoverCatalog({ topic: "nonexistent_xyz", strict: true });
    assert.equal(found.resolution, "CATALOG_MISS");
    assert.deepEqual(found.endpoints, []);
    assert.equal(found.traderTool, null);
    assert.equal(found.matchedEndpoint, null);
  });

  it("maps disclosures to the filings tool", () => {
    const found = discoverCatalog({ topic: "disclosures", strict: true });
    assert.equal(found.resolution, "MAPPED_TOOL");
    assert.equal(found.traderTool, "get_company_disclosures");
    assert.equal(found.matchedEndpoint.path, "/api/v1/agent/disclosures");
    assert.equal(found.endpoints.length, 1);
  });

  it("names a callable route that has no trader tool", () => {
    const found = discoverCatalog({ topic: "portfolio", strict: true });
    assert.equal(found.resolution, "TOOL_UNMAPPED");
    assert.equal(found.traderTool, null);
    assert.equal(found.matchedEndpoint.path, "/api/v1/agent/portfolio");
  });

  it("does not guess when heatmap matches several routes", () => {
    const found = discoverCatalog({ topic: "heatmap", strict: true });
    assert.equal(found.resolution, "AMBIGUOUS_MATCH");
    assert.equal(found.traderTool, null);
    assert.equal(found.matchedEndpoint, null);
    assert.ok(found.endpoints.length > 1);
  });

  it("keeps the full-list fallback for chat", () => {
    const found = discoverCatalog({ topic: "nonexistent_xyz" });
    assert.equal(found.resolution, undefined);
    assert.ok(found.endpoints.length > 1);
    assert.ok(found.notCallable.length > 0);
  });

  it("does not treat a two-letter token as a route match", () => {
    const found = discoverCatalog({ topic: "pe", strict: true });
    assert.equal(found.resolution, "EMPTY_QUERY");
    assert.deepEqual(found.endpoints, []);
  });

  it("refuses a not-callable route", () => {
    assert.equal(
      resolveTraderTool({ method: "POST", path: "/api/v1/agent/chat" }),
      null
    );
  });

  it("recognizes a stored metric id and rejects an unknown phrase", () => {
    assert.equal(isKnownMetricTopic("FCFConversionCurrent"), true);
    assert.equal(isKnownMetricTopic("nonexistent_xyz"), false);
  });
});
