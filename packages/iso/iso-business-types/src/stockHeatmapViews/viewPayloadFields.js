/** Sanitizers for the individual fields of a stock heatmap view payload. */

const VALID_FILTER_OPS = new Set([
  'eq',
  'gte',
  'lte',
  'gt',
  'lt',
  'between',
  'in',
  'notIn',
  'contains',
]);

function trimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** Keep only non-blank strings (untrimmed), or `fallback` when `raw` is not an array. */
export function nonBlankStrings(raw, fallback) {
  if (!Array.isArray(raw)) return fallback;
  return raw.filter((key) => typeof key === 'string' && key.trim());
}

/** Trimmed non-blank strings; null when `raw` is missing or not an array. */
export function normalizeStringArray(raw) {
  if (raw == null) return null;
  if (!Array.isArray(raw)) return null;
  const arr = raw
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => value.trim());
  return arr.length ? arr : [];
}

export function normalizeMetricFilters(raw) {
  if (!Array.isArray(raw)) return [];
  const normalized = [];
  for (const rule of raw) {
    if (!rule || typeof rule !== 'object') continue;
    const field = trimmedString(rule.field);
    const op = trimmedString(rule.op);
    if (!field || !VALID_FILTER_OPS.has(op)) continue;
    if (rule.value === undefined) continue;
    normalized.push({ field, op, value: rule.value });
  }
  return normalized;
}

/** Positive finite weights keyed by trimmed metric id. */
export function normalizeWeights(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const weights = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== 'string' || !key.trim()) continue;
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) {
      weights[key.trim()] = n;
    }
  }
  return weights;
}

export function normalizeSorts(raw) {
  if (!Array.isArray(raw)) return [];
  const sorts = [];
  for (const spec of raw) {
    if (!spec || typeof spec !== 'object') continue;
    const field = trimmedString(spec.field);
    if (!field) continue;
    sorts.push({ field, order: spec.order === 'asc' ? 'asc' : 'desc' });
  }
  return sorts;
}

/** `{ period: [min, max] }` with both bounds finite; other entries dropped. */
export function normalizeViewPriceRangeFilters(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const normalized = {};
  for (const [period, range] of Object.entries(raw)) {
    if (!Array.isArray(range) || range.length !== 2) continue;
    const min = Number(range[0]);
    const max = Number(range[1]);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      normalized[period] = [min, max];
    }
  }
  return normalized;
}
