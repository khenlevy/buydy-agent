import { describe, expect, it } from "vitest";
import { exponentialBackoffMs } from "../../src/index.js";

describe("exponentialBackoffMs", () => {
  it("doubles from the base per attempt", () => {
    expect([0, 1, 2, 3].map((a) => exponentialBackoffMs(a, { baseMs: 1000 }))).toEqual([
      1000, 2000, 4000, 8000,
    ]);
  });

  it("stops at the cap", () => {
    expect(exponentialBackoffMs(6, { baseMs: 100, capMs: 10_000 })).toBe(6400);
    expect(exponentialBackoffMs(7, { baseMs: 100, capMs: 10_000 })).toBe(10_000);
  });
});
