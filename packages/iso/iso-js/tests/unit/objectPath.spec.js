import { describe, it, expect } from "vitest";
import {
  getNestedValue,
  getNestedValueFromDotPath,
} from "../../src/objectPath.js";

describe("getNestedValue", () => {
  it("returns source when pathSegments is empty", () => {
    expect(getNestedValue({ a: 1 }, [])).toEqual({ a: 1 });
    expect(getNestedValue(null, [])).toBe(null);
  });

  it("returns undefined for null/undefined mid-path", () => {
    expect(getNestedValue({ a: { b: null } }, ["a", "b", "c"])).toBeUndefined();
    expect(getNestedValue({ a: null }, ["a", "b"])).toBeUndefined();
  });

  it("traverses nested objects", () => {
    const o = { metrics: { x: { y: 42 } } };
    expect(getNestedValue(o, ["metrics", "x", "y"])).toBe(42);
  });

  it("returns undefined when key missing", () => {
    expect(getNestedValue({ a: {} }, ["a", "missing"])).toBeUndefined();
  });

  it("handles undefined source", () => {
    expect(getNestedValue(undefined, ["a"])).toBeUndefined();
  });
});

describe("getNestedValueFromDotPath", () => {
  it("returns source for empty string", () => {
    expect(getNestedValueFromDotPath({ x: 1 }, "")).toEqual({ x: 1 });
  });

  it("splits and traverses", () => {
    expect(getNestedValueFromDotPath({ a: { b: 3 } }, "a.b")).toBe(3);
  });
});
