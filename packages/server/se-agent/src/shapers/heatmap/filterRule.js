/** Matches one `{ field, op, value }` heatmap metric rule against a company's raw cell. */
import { readRawMetric } from "./readRawMetric.js";

/** Operators that compare the raw cell as-is. */
const VALUE_MATCHERS = Object.freeze({
  in: (cell, target) => Array.isArray(target) && target.includes(cell),
  notIn: (cell, target) => !Array.isArray(target) || !target.includes(cell),
  contains: (cell, target) =>
    typeof cell === "string" && cell.toLowerCase().includes(String(target ?? "").toLowerCase()),
  eq: (cell, target) => cell === target,
});

/** Operators that need a finite numeric cell. A malformed `between` band passes. */
const NUMERIC_MATCHERS = Object.freeze({
  gte: (num, target) => num >= Number(target),
  gt: (num, target) => num > Number(target),
  lte: (num, target) => num <= Number(target),
  lt: (num, target) => num < Number(target),
  between: (num, target) =>
    Array.isArray(target) && target.length === 2
      ? num >= Number(target[0]) && num <= Number(target[1])
      : true,
});

/**
 * A malformed rule passes. Value operators decide on the raw cell. Any other operator
 * fails a missing or non-numeric cell; an unknown operator passes a numeric one.
 *
 * @param {Record<string, unknown>} company
 * @param {{ field?: string, op?: string, value?: unknown }} rule
 */
export function matchesFilterRule(company, rule) {
  if (!rule || typeof rule !== "object" || !rule.field || !rule.op) return true;
  const cell = readRawMetric(company, rule.field);
  const op = String(rule.op).trim();
  if (Object.hasOwn(VALUE_MATCHERS, op)) return VALUE_MATCHERS[op](cell, rule.value);

  const num = Number(cell);
  if (cell === null || cell === undefined || !Number.isFinite(num)) return false;
  return Object.hasOwn(NUMERIC_MATCHERS, op) ? NUMERIC_MATCHERS[op](num, rule.value) : true;
}
