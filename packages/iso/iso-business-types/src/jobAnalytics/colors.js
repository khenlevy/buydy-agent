import { getJobs } from '../jobs.js';

const FALLBACK_PALETTE = Object.freeze([
  '#3b82f6',
  '#22c55e',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f97316',
  '#6366f1',
  '#14b8a6',
  '#a855f7',
  '#eab308',
  '#64748b',
  '#0ea5e9',
  '#10b981',
  '#d946ef',
  '#78716c',
  '#2563eb',
  '#dc2626',
]);

let colorByJobNameCache = null;

function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Stable job-name → hex color map from catalog order + hash fallback.
 */
export function buildJobColorMap() {
  if (colorByJobNameCache) return colorByJobNameCache;
  const map = new Map();
  getJobs().forEach((job, index) => {
    map.set(job.name, FALLBACK_PALETTE[index % FALLBACK_PALETTE.length]);
  });
  colorByJobNameCache = map;
  return map;
}

/**
 * @param {string} jobName
 */
export function getJobColor(jobName) {
  const map = buildJobColorMap();
  if (map.has(jobName)) return map.get(jobName);
  return FALLBACK_PALETTE[hashString(jobName) % FALLBACK_PALETTE.length];
}

/**
 * @returns {Record<string, string>}
 */
export function getJobColorLegend() {
  const map = buildJobColorMap();
  return Object.fromEntries(map.entries());
}

/** Test helper */
export function resetJobColorCacheForTests() {
  colorByJobNameCache = null;
}
