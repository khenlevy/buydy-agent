import { describe, expect, it } from "vitest";
import { openExchangesByClose } from "../../src/openExchanges.js";

describe("openExchangesByClose", () => {
  it("returns only open exchanges, soonest close first", () => {
    const at = new Date("2026-11-18T16:00:00Z");
    const open = openExchangesByClose(at);
    expect(open.length).toBeGreaterThan(0);
    expect(open.some((row) => row.minutesUntilClose == null)).toBe(false);
    for (let i = 1; i < open.length; i += 1) {
      expect(open[i].minutesUntilClose).toBeGreaterThanOrEqual(open[i - 1].minutesUntilClose);
    }
    expect(open.map((row) => row.exchangeCode)).toContain("US");
  });
});
