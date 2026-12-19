/**
 * Display formatters for job analytics UI.
 */

/**
 * @param {number|null|undefined} ms
 */
export function formatDurationMs(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const min = sec / 60;
  if (min < 60) return `${min.toFixed(1)}m`;
  const hr = min / 60;
  if (hr < 24) return `${hr.toFixed(1)}h`;
  return `${(hr / 24).toFixed(1)}d`;
}

/**
 * @param {string} dateKey YYYY-MM-DD
 */
export function formatDayLabel(dateKey) {
  if (!dateKey || typeof dateKey !== 'string') return '';
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * @param {number} days
 * @returns {string[]}
 */
export function buildUtcDayRangeKeys(days) {
  const n = Math.max(1, Math.floor(days));
  const keys = [];
  const now = new Date();
  const todayStart = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  for (let i = n - 1; i >= 0; i--) {
    const ms = todayStart - i * 24 * 60 * 60 * 1000;
    keys.push(new Date(ms).toISOString().slice(0, 10));
  }
  return keys;
}
