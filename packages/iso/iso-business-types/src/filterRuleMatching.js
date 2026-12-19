/** Screener filter-rule matching ({ field, op, value } rules against a row of cells), shared by API and web. */

/**
 * Strict `includes`, else numeric equality (so "7" matches 7).
 * @param {unknown[]} list @param {unknown} cell
 */
export function listIncludesValue(list, cell) {
  if (!Array.isArray(list)) return false;
  if (list.includes(cell)) return true;
  const cn = Number(cell);
  if (!Number.isFinite(cn)) return false;
  return list.some((item) => {
    const n = Number(item);
    return Number.isFinite(n) && n === cn;
  });
}

/** Both sides must be finite numbers, then `compare(cell, target)` decides. */
const numericMatcher = (compare) => (cell, value) => {
  const cn = Number(cell);
  const n = Number(value);
  return Number.isFinite(cn) && Number.isFinite(n) && compare(cn, n);
};

function matchesBetween(cell, value) {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const min = Number(value[0]);
  const max = Number(value[1]);
  const cn = Number(cell);
  if (!Number.isFinite(cn) || !Number.isFinite(min) || !Number.isFinite(max))
    return false;
  return cn >= min && cn <= max;
}

/**
 * Operator → predicate(cell, value). Unknown operators fail the row.
 * Note: a null cell coerces to 0 for `eq` and the numeric operators (current prod behaviour).
 */
export const FILTER_RULE_MATCHERS = Object.freeze({
  eq: (cell, value) => cell === value || Number(cell) === Number(value),
  gte: numericMatcher((c, n) => c >= n),
  lte: numericMatcher((c, n) => c <= n),
  gt: numericMatcher((c, n) => c > n),
  lt: numericMatcher((c, n) => c < n),
  in: (cell, value) => Array.isArray(value) && listIncludesValue(value, cell),
  notIn: (cell, value) =>
    Array.isArray(value) && !listIncludesValue(value, cell),
  contains: (cell, value) =>
    cell != null &&
    value != null &&
    String(cell).toLowerCase().includes(String(value).toLowerCase()),
  between: matchesBetween,
});

const hasOwn = Object.prototype.hasOwnProperty;
const knowsEveryField = () => true;

/** One rule: malformed fails, unknown field passes, otherwise the operator decides. */
function ruleMatchesRow(rule, row, isKnownField) {
  const { field, op, value } = rule;
  if (!field || typeof op !== 'string') return false;
  if (!isKnownField(field)) return true;
  const matcher = hasOwn.call(FILTER_RULE_MATCHERS, op)
    ? FILTER_RULE_MATCHERS[op]
    : null;
  return matcher ? matcher(row[field], value) : false;
}

/**
 * True when the row passes every rule (an empty or missing list passes).
 * @param {Array<{ field: string, op: string, value: unknown }>} filters
 * @param {Record<string, unknown>} row field id → cell value
 * @param {{ isKnownField?: (field: string) => boolean }} [options] rules on unknown fields are skipped (default: every field is known)
 */
export function rowMatchesFilterRules(
  filters,
  row,
  { isKnownField = knowsEveryField } = {},
) {
  if (!Array.isArray(filters) || filters.length === 0) return true;
  return filters.every((rule) => ruleMatchesRow(rule, row, isKnownField));
}
