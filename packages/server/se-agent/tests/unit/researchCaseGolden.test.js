import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, it, mock } from "node:test";
import { runGoldenCases } from "./helpers/researchCaseGoldenCases.js";

const FIXTURE = new URL("./fixtures/researchCaseGolden.json", import.meta.url);
const WALL_CLOCK = Date.parse("2026-10-29T17:00:00.000Z");

/**
 * Pins the research case and controller output across four market clocks.
 * Regenerate only for an intended behaviour change: UPDATE_GOLDEN=1 yarn test.
 */
describe("research case golden behaviour", () => {
  it("matches the stored output for every case and clock", async () => {
    mock.timers.enable({ apis: ["Date"], now: WALL_CLOCK });
    let actual;
    try {
      actual = JSON.parse(JSON.stringify(await runGoldenCases()));
    } finally {
      mock.timers.reset();
    }
    if (process.env.UPDATE_GOLDEN === "1") {
      writeFileSync(FIXTURE, `${JSON.stringify(actual, null, 1)}\n`);
    }
    const expected = JSON.parse(readFileSync(FIXTURE, "utf8"));
    for (const key of Object.keys(expected)) {
      assert.deepEqual(actual[key], expected[key], `golden section ${key}`);
    }
    assert.deepEqual(Object.keys(actual), Object.keys(expected));
  });
});
