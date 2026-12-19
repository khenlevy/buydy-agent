/**
 * Shared ETF filter matching helpers (screener + heatmap).
 */

/**
 * Case-insensitive substring match for text filter fields.
 * `etfDescription` also matches `name` so heatmap table text is searchable.
 *
 * @param {string} field
 * @param {Record<string, unknown>} row
 * @param {unknown} value
 */
export function matchesTextContainsField(field, row, value) {
  if (value == null) return false;
  const needle = String(value).toLowerCase();
  if (!needle) return false;

  const haystacks = field === "etfDescription" ? [row[field], row.name] : [row[field]];

  return haystacks.some((cell) => cell != null && String(cell).toLowerCase().includes(needle));
}

/**
 * Build a flat row for filter matching from an ETF heatmap child.
 * Metric values in `raw` override static `cells` when keys collide.
 *
 * @param {object} child
 */
export function buildHeatmapChildFilterRow(child) {
  return {
    symbol: child.symbol,
    name: child.name,
    computedLabels: child.labels ?? [],
    ...(child.cells ?? {}),
    ...(child.raw ?? {}),
  };
}

/**
 * @param {Array<{ field?: string }>|null|undefined} filters
 * @returns {string[]}
 */
export function extractEtfFilterFieldIds(filters) {
  if (!Array.isArray(filters) || filters.length === 0) return [];
  return [
    ...new Set(
      filters
        .map((rule) => (typeof rule?.field === "string" ? rule.field.trim() : ""))
        .filter(Boolean)
    ),
  ];
}

/**
 * @param {string|string[]|null|undefined} raw
 * @returns {Array<{ field: string, op: string, value: unknown }>}
 */
export function parseEtfHeatmapFiltersParam(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Static (non-metric) field ids needed for fundamentals projection.
 *
 * @param {string[]} filterFieldIds
 * @param {string[]} uiMetricIds
 */
export function resolveHeatmapStaticFilterFieldIds(filterFieldIds, uiMetricIds) {
  const metricSet = new Set(uiMetricIds);
  return [
    ...new Set(
      filterFieldIds.filter(
        (id) =>
          id && id !== "symbol" && id !== "computedLabels" && id !== "name" && !metricSet.has(id)
      )
    ),
  ];
}
