import { getNestedValue } from '@buydy/iso-js';

/** Bump when coverage array semantics or universe fields change. */
export const STOCK_HEATMAP_COVERAGE_VERSION = 'STOCK_HEATMAP_COVERAGE_V1';

export const HEATMAP_COVERAGE_STATE_COLLECTION = 'heatmap_coverage_state';

const LARGE_CAP_MARKET_CAP = 1_000_000_000;

function isFiniteNumber(value) {
  return value != null && value !== '' && Number.isFinite(Number(value));
}

function setNestedObject(obj, dotPath, value) {
  const segments = dotPath.split('.');
  let current = obj;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (
      !(seg in current) ||
      typeof current[seg] !== 'object' ||
      current[seg] === null
    ) {
      current[seg] = {};
    }
    current = current[seg];
  }
  current[segments[segments.length - 1]] = value;
}

/**
 * Build nested percentile subtree from flat dbField → percentile map.
 * @param {Record<string, number|null|undefined>} percentileMap
 */
export function buildPercentileSubtreeFromFlatMap(percentileMap = {}) {
  const subtree = {};
  for (const [dbField, percentile] of Object.entries(percentileMap)) {
    if (!isFiniteNumber(percentile)) continue;
    setNestedObject(subtree, dbField, Number(percentile));
  }
  return subtree;
}

/**
 * Exact dbField paths covered in this percentile run (finite percentile assigned).
 * @param {Record<string, number|null|undefined>} percentileMap
 * @returns {string[]}
 */
export function buildHeatmapCoverageArrayFromPercentileMap(percentileMap = {}) {
  const covered = [];
  for (const [dbField, percentile] of Object.entries(percentileMap)) {
    if (isFiniteNumber(percentile)) {
      covered.push(dbField);
    }
  }
  covered.sort();
  return covered;
}

/**
 * True when stored coverage includes every requested dbField.
 */
export function hasHeatmapCoverageForMetrics(
  coverageArray = [],
  requestedDbFields = [],
) {
  if (!Array.isArray(coverageArray) || requestedDbFields.length === 0) {
    return false;
  }
  const covered = new Set(coverageArray);
  return requestedDbFields.every((dbField) => covered.has(dbField));
}

/**
 * True when coverage metadata matches the current schema version.
 */
export function isCurrentHeatmapCoverageMeta(meta = {}) {
  return meta?.version === STOCK_HEATMAP_COVERAGE_VERSION;
}

/**
 * Optional guard: verify raw + percentile still exist for requested metrics.
 */
export function verifyHeatmapMetricCompleteness(
  metricsDoc = {},
  percentilesField,
  requestedDbFields = [],
) {
  const rawRoot = metricsDoc?.metrics ?? metricsDoc ?? {};
  const percentileRoot = rawRoot?.percentiles?.[percentilesField] ?? {};

  return requestedDbFields.every((dbField) => {
    const segments = dbField.split('.');
    const rawValue = getNestedValue(rawRoot, segments);
    const percentileValue = getNestedValue(percentileRoot, segments);
    return isFiniteNumber(rawValue) && isFiniteNumber(percentileValue);
  });
}

/**
 * Denormalized universe fields written alongside coverage during percentile jobs.
 */
export function buildHeatmapUniverseFields({
  sector,
  industry,
  companyName,
  marketCap,
} = {}) {
  const cap = marketCap != null ? Number(marketCap) : null;
  return {
    sector: sector || 'Unknown',
    industry: industry || 'Unknown',
    companyName: companyName || null,
    marketCap: Number.isFinite(cap) ? cap : null,
    largeCap: Number.isFinite(cap) ? cap >= LARGE_CAP_MARKET_CAP : false,
  };
}

export function buildHeatmapCoverageMeta({
  runId,
  computedAt = new Date(),
} = {}) {
  return {
    version: STOCK_HEATMAP_COVERAGE_VERSION,
    runId: runId || null,
    computedAt: computedAt instanceof Date ? computedAt : new Date(computedAt),
  };
}
