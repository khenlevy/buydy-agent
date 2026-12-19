import { describe, it, expect } from "vitest";
import {
  percentageChange,
  strictPercentChange,
  calculatePercentageChange,
  calculateCoefficientOfVariation,
} from "../../src/timeSeries.js";

describe("percentageChange", () => {
  it("oldValue 0, newValue > 0, asPercent → 1000", () =>
    expect(percentageChange(0, 10, { asPercent: true })).toBe(1000));
  it("oldValue 0, newValue < 0, asPercent → -1000", () =>
    expect(percentageChange(0, -10, { asPercent: true })).toBe(-1000));
  it("oldValue 0, newValue 0 → 0", () => expect(percentageChange(0, 0)).toBe(0));
  it("NaN/Infinity → null", () => {
    expect(percentageChange(NaN, 5)).toBeNull();
    expect(percentageChange(5, NaN)).toBeNull();
  });
  it("decimal mode (100, 105) → 0.05", () =>
    expect(percentageChange(100, 105)).toBeCloseTo(0.05, 10));
  it("percent mode (100, 105) → 5", () =>
    expect(percentageChange(100, 105, { asPercent: true })).toBe(5));
  it("negative oldValue (-100, -90) → 0.1", () =>
    expect(percentageChange(-100, -90)).toBeCloseTo(0.1, 10));
  it("custom zeroValue", () =>
    expect(percentageChange(0, 10, { asPercent: true, zeroValue: 500 })).toBe(500));
});

describe("strictPercentChange", () => {
  it("returns null when the base is 0 and the new value is not", () => {
    expect(strictPercentChange(0, 10, { asPercent: true })).toBeNull();
    expect(strictPercentChange(0, -4, { asPercent: true })).toBeNull();
  });
  it("returns 0 when both values are 0", () => {
    expect(strictPercentChange(0, 0, { asPercent: true })).toBe(0);
  });
  it("returns null for non-finite inputs", () => {
    expect(strictPercentChange(NaN, 5, { asPercent: true })).toBeNull();
    expect(strictPercentChange(5, Infinity, { asPercent: true })).toBeNull();
  });
  it("matches percentageChange when the base is non-zero", () => {
    expect(strictPercentChange(100, 110, { asPercent: true })).toBe(10);
    expect(strictPercentChange(100, 110)).toBeCloseTo(0.1, 10);
  });
});

describe("calculatePercentageChange", () => {
  it("startValue 0 → defaultValue", () =>
    expect(calculatePercentageChange(0, 10, null)).toBe(null));
  it("startValue negative → defaultValue (isPositiveNumber false)", () =>
    expect(calculatePercentageChange(-100, -90, 999)).toBe(999));
  it("startValue NaN → defaultValue", () =>
    expect(calculatePercentageChange(NaN, 5, 42)).toBe(42));
  it("valid (100, 105) → 0.05", () =>
    expect(calculatePercentageChange(100, 105)).toBeCloseTo(0.05, 10));
  it("invalid returns default", () =>
    expect(calculatePercentageChange(0, 10)).toBe(null));
});

describe("calculateCoefficientOfVariation", () => {
  it("empty → null", () => expect(calculateCoefficientOfVariation([])).toBeNull());
  it("mean 0 → null", () =>
    expect(calculateCoefficientOfVariation([0, 0, 0])).toBeNull());
  it("valid data", () => {
    const r = calculateCoefficientOfVariation([10, 20, 30]);
    expect(r).not.toBeNull();
    expect(r).toBeGreaterThan(0);
  });
});
