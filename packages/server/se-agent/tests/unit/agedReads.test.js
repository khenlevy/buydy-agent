import assert from "node:assert/strict";
import test from "node:test";
import { shouldReuseEvidence } from "../../src/research/case/caseLifecycle.js";

const now = new Date("2026-12-31T12:00:00Z");
const read = (operation, hoursAgo) => ({
  operation,
  state: "OBSERVED",
  findings: {},
  fetchedAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
});

test("a saved deep dive or filing read is reused for six hours, then read again", () => {
  for (const operation of ["deep_dive", "filing_review"]) {
    assert.equal(shouldReuseEvidence(read(operation, 1), now), true);
    assert.equal(shouldReuseEvidence(read(operation, 7), now), false);
  }
});
