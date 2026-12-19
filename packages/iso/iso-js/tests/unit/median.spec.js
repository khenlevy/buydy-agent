import { describe, expect, it } from "vitest";
import { median } from "../../src/index.js";

describe("median", () => {
  it("ignores input order and non-finite values", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, NaN, 1, 3, 2])).toBe(2.5);
  });

  it("returns null when there are no finite values", () => {
    expect(median([])).toBeNull();
    expect(median([NaN])).toBeNull();
    expect(median(null)).toBeNull();
  });
});
