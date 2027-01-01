/**
 * Job run duration helpers (pure, no I/O).
 */

import { utcDayKey } from '@buydy/iso-js';

/**
 * @param {unknown} value
 * @returns {Date|null}
 */
export function coerceDate(value) {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/**
 * @param {{ startedAt?: unknown, endedAt?: unknown, durationMs?: unknown }} run
 * @returns {number|null}
 */
export function computeRunDurationMs(run) {
  if (typeof run.durationMs === 'number' && Number.isFinite(run.durationMs)) {
    return run.durationMs >= 0 ? run.durationMs : null;
  }
  const started = coerceDate(run.startedAt);
  const ended = coerceDate(run.endedAt);
  if (!started || !ended) return null;
  const ms = ended.getTime() - started.getTime();
  return ms >= 0 ? ms : null;
}

/**
 * Runs eligible for daily duration chart (finished with valid timestamps).
 * @param {{ startedAt?: unknown, endedAt?: unknown, status?: string }} run
 */
export function isValidRunForDailyChart(run) {
  const started = coerceDate(run.startedAt);
  const ended = coerceDate(run.endedAt);
  if (!started || !ended) return false;
  return ended.getTime() >= started.getTime();
}

/**
 * @param {Date} date
 * @returns {string|null} YYYY-MM-DD UTC
 */
export function utcDayKeyFromDate(date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  return utcDayKey(date) || null;
}

/**
 * @param {unknown} endedAt
 * @returns {string|null}
 */
export function utcDayKeyFromEndedAt(endedAt) {
  const ended = coerceDate(endedAt);
  return ended ? utcDayKeyFromDate(ended) : null;
}
