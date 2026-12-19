import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("@buydy/se-index-catalog", () => {
  it("loads the package entry", async () => {
    const mod = await import("../../src/index.js");
    assert.equal(typeof mod.flattenTrackedIndexes, "function");
  });
});
