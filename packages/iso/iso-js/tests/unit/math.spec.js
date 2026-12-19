import { describe, it, expect } from "vitest";
import {
  safeDiv,
  geometricMean,
  standardDeviation,
  clamp,
  isPositiveNumber,
  calculateIQR,
  detectOutliers,
  capItemsByIQR,
  sum,
  average,
  trimmedMean,
  cagrSimple,
} from "../../src/math.js";

describe("safeDiv", () => {
  it("100/10 → 10", () => expect(safeDiv(100, 10)).toBe(10));
  it("1/0 → defaultValue (0)", () => expect(safeDiv(1, 0)).toBe(0));
  it("1/0 with custom default → custom", () => expect(safeDiv(1, 0, -999)).toBe(-999));
  it("1/-0 → defaultValue", () => expect(safeDiv(1, -0)).toBe(0));
  it("denom below EPSILON → defaultValue", () =>
    expect(safeDiv(1, Number.EPSILON / 2)).toBe(0));
  it("NaN numerator → defaultValue", () => expect(safeDiv(NaN, 5)).toBe(0));
  it("NaN numerator with custom default", () => expect(safeDiv(NaN, 5, 42)).toBe(42));
  it("NaN denominator → defaultValue", () => expect(safeDiv(5, NaN)).toBe(0));
  it("null/undefined → defaultValue", () => {
    expect(safeDiv(null, 5)).toBe(0);
    expect(safeDiv(5, undefined)).toBe(0);
  });
  it("string coercion", () => expect(safeDiv("10", "2")).toBe(5));
  it("custom default null", () => expect(safeDiv(1, 0, null)).toBe(null));
  it("normal cases", () => {
    expect(safeDiv(100, 10)).toBe(10);
    expect(safeDiv(-6, 2)).toBe(-3);
  });
  it("Infinity/Infinity → defaultValue (num not finite)", () => {
    expect(safeDiv(Infinity, Infinity)).toBe(0);
    expect(safeDiv(Infinity, Infinity, 42)).toBe(42);
  });
});

describe("geometricMean", () => {
  it("empty array → null", () => expect(geometricMean([])).toBeNull());
  it("empty with custom default", () => expect(geometricMean([], 42)).toBe(42));
  it("all zeros → null", () => expect(geometricMean([0, 0, 0])).toBeNull());
  it("all negative → null", () => expect(geometricMean([-1, -2, -3])).toBeNull());
  it("mixed negatives filtered", () =>
    expect(geometricMean([-1, 2, 4])).toBeCloseTo(Math.sqrt(8), 10));
  it("single element", () => expect(geometricMean([42])).toBe(42));
  it("golden [1.1, 1.1] → 1.1", () => expect(geometricMean([1.1, 1.1])).toBe(1.1));
  it("golden [2, 8] → 4", () => expect(geometricMean([2, 8])).toBe(4));
  it("golden [1, 2, 4] → 2", () => expect(geometricMean([1, 2, 4])).toBeCloseTo(2, 10));
  it("string coercion", () => expect(geometricMean(["2", "8"])).toBe(4));
  it("very small positive", () =>
    expect(geometricMean([1e-300, 1e-300])).toBeCloseTo(1e-300, 5));
  it("very large positive", () => {
    const r = geometricMean([1e300, 1e300]);
    expect(r).toBeGreaterThan(1e299);
    expect(r).toBeLessThanOrEqual(1e300);
  });
});

describe("standardDeviation", () => {
  it("empty → 0", () => expect(standardDeviation([])).toBe(0));
  it("single element → 0", () => expect(standardDeviation([7])).toBe(0));
  it("all same → 0", () => expect(standardDeviation([10, 10, 10])).toBe(0));
  it("[10, 20, 30] → ~8.16", () => {
    const r = standardDeviation([10, 20, 30]);
    expect(r).toBeCloseTo(8.164966, 4);
  });
  it("NaN/Infinity filtered", () => {
    const r = standardDeviation([1, NaN, 2, Infinity]);
    expect(r).toBeCloseTo(standardDeviation([1, 2]), 5);
  });
  it("negative values", () => {
    const r = standardDeviation([-10, 0, 10]);
    expect(r).toBeCloseTo(8.164966, 4);
  });
});

describe("clamp", () => {
  it("NaN passthrough", () => expect(clamp(NaN, 0, 10)).toBeNaN());
  it("Infinity returns value (non-finite passthrough)", () =>
    expect(clamp(Infinity, 0, 10)).toBe(Infinity));
  it("-Infinity returns value (non-finite passthrough)", () =>
    expect(clamp(-Infinity, 0, 10)).toBe(-Infinity));
  it("min > max returns min (Math.min then Math.max)", () =>
    expect(clamp(5, 10, 0)).toBe(10));
  it("value within range", () => expect(clamp(5, 0, 10)).toBe(5));
  it("default bounds", () => expect(clamp(5)).toBe(5));
});

describe("isPositiveNumber", () => {
  it("0 → false", () => expect(isPositiveNumber(0)).toBe(false));
  it("-0 → false", () => expect(isPositiveNumber(-0)).toBe(false));
  it("negative → false", () => expect(isPositiveNumber(-1)).toBe(false));
  it("Infinity → false", () => expect(isPositiveNumber(Infinity)).toBe(false));
  it("NaN → false", () => expect(isPositiveNumber(NaN)).toBe(false));
  it("null → false", () => expect(isPositiveNumber(null)).toBe(false));
  it("undefined → false", () => expect(isPositiveNumber(undefined)).toBe(false));
  it("small positive → true", () => expect(isPositiveNumber(Number.MIN_VALUE)).toBe(true));
  it("1 → true", () => expect(isPositiveNumber(1)).toBe(true));
});

describe("calculateIQR", () => {
  it("empty → null", () => expect(calculateIQR([])).toBeNull());
  it("not array → null", () => expect(calculateIQR(null)).toBeNull());
  it("single element → null", () => expect(calculateIQR([1])).toBeNull());
  it("all same → null", () => expect(calculateIQR([5, 5, 5, 5])).toBeNull());
  it("valid 4+ elements", () => {
    const r = calculateIQR([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r).not.toBeNull();
    // n=8, q1Index=floor(8*0.25)=2, q3Index=floor(8*0.75)=6
    expect(r.q1).toBe(3);
    expect(r.q3).toBe(7);
    expect(r.iqr).toBe(4);
    expect(r.lowerBound).toBe(3 - 1.5 * 4);
    expect(r.upperBound).toBe(7 + 1.5 * 4);
  });
  it("unsorted input", () => {
    const r = calculateIQR([4, 1, 3, 2]);
    expect(r).not.toBeNull();
    expect(r.iqr).toBeGreaterThan(0);
  });
});

describe("detectOutliers", () => {
  it("< 4 elements → stats null", () => {
    const r = detectOutliers([1, 2, 3]);
    expect(r.stats).toBeNull();
    expect(r.outliers).toEqual([]);
  });
  it("all same → stats null", () => {
    const r = detectOutliers([5, 5, 5, 5]);
    expect(r.stats).toBeNull();
  });
  it("detects outliers", () => {
    const r = detectOutliers([1, 2, 3, 4, 100]);
    expect(r.stats).not.toBeNull();
    expect(r.outliers).toContain(4);
  });
});

describe("sum", () => {
  it("empty → 0", () => expect(sum([])).toBe(0));
  it("all NaN → 0", () => expect(sum([NaN, NaN])).toBe(0));
  it("mixed", () => expect(sum([1, NaN, 2])).toBe(3));
  it("normal", () => expect(sum([1, 2, 3])).toBe(6));
});

describe("average", () => {
  it("empty → 0", () => expect(average([])).toBe(0));
  it("all filtered → 0", () => expect(average([NaN, NaN])).toBe(0));
  it("normal", () => expect(average([1, 2, 3])).toBe(2));
});

describe("trimmedMean", () => {
  it("empty → 0", () => expect(trimmedMean([])).toBe(0));
  it("[1,2,3,4,5] with 0.2 trim → 3", () =>
    expect(trimmedMean([1, 2, 3, 4, 5], 0.2)).toBe(3));
  it("trimFraction 0 → average of all", () =>
    expect(trimmedMean([1, 2, 3, 4, 5], 0)).toBe(3));
  it("single element", () => expect(trimmedMean([7], 0.2)).toBe(7));
  it("trimFraction 0.49 → fallback to average", () => {
    const r = trimmedMean([1, 2], 0.49);
    expect(r).toBe(1.5);
  });
  it("negative trimFraction clamped", () => {
    const r = trimmedMean([1, 2, 3], -0.1);
    expect(r).toBe(2);
  });
  it("trimFraction 0.5 clamped to 0.49", () => {
    const r = trimmedMean([1, 2, 3, 4, 5], 0.5);
    expect(r).toBe(3);
  });
});

describe("cagrSimple", () => {
  it("startValue 0 → null", () => expect(cagrSimple(0, 100, 5)).toBeNull());
  it("endValue 0 → null", () => expect(cagrSimple(100, 0, 5)).toBeNull());
  it("periods 0 → null", () => expect(cagrSimple(100, 121, 0)).toBeNull());
  it("periods negative → null", () => expect(cagrSimple(100, 121, -1)).toBeNull());
  it("NaN inputs → null", () => expect(cagrSimple(NaN, 121, 5)).toBeNull());
  it("golden (100, 121, 2) → 0.1", () =>
    expect(cagrSimple(100, 121, 2)).toBeCloseTo(0.1, 10));
  it("declining (100, 81, 2) → -0.1", () =>
    expect(cagrSimple(100, 81, 2)).toBeCloseTo(-0.1, 10));
  it("custom default", () => expect(cagrSimple(0, 100, 5, -999)).toBe(-999));
  it("no change (100, 100, 1) → 0", () => expect(cagrSimple(100, 100, 1)).toBe(0));
});

describe("capItemsByIQR", () => {
  it("returns wasCapped false when fewer than 4 items", () => {
    const out = capItemsByIQR([{ symbol: "A", value: 1 }]);
    expect(out[0].wasCapped).toBe(false);
  });

  it("caps extreme values toward IQR bounds", () => {
    const items = [
      { symbol: "A", value: 10 },
      { symbol: "B", value: 11 },
      { symbol: "C", value: 12 },
      { symbol: "D", value: 13 },
      { symbol: "E", value: 14 },
      { symbol: "F", value: 15 },
      { symbol: "G", value: 16 },
      { symbol: "H", value: 1000 },
    ];
    const out = capItemsByIQR(items);
    const h = out.find((x) => x.symbol === "H");
    expect(h.wasCapped).toBe(true);
    expect(h.value).toBeLessThan(1000);
  });
});
