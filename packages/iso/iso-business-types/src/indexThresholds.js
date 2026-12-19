export const INDEX_THRESHOLD_WINDOWS = Object.freeze([
  { key: '1m', months: 1, label: '1m', color: '#22c55e' },
  { key: '3m', months: 3, label: '3m', color: '#14b8a6' },
  { key: '6m', months: 6, label: '6m', color: '#eab308' },
  { key: '9m', months: 9, label: '9m', color: '#f97316' },
  { key: '12m', months: 12, label: '12m', color: '#ef4444' },
]);

export const INDEX_THRESHOLD_KEYS = Object.freeze(
  INDEX_THRESHOLD_WINDOWS.map((window) => window.key),
);

export const INDEX_THRESHOLD_MONTHS = Object.freeze(
  Object.fromEntries(
    INDEX_THRESHOLD_WINDOWS.map((window) => [window.key, window.months]),
  ),
);

export const INDEX_THRESHOLD_LABELS = Object.freeze(
  Object.fromEntries(
    INDEX_THRESHOLD_WINDOWS.map((window) => [window.key, window.label]),
  ),
);

export const INDEX_THRESHOLD_COLORS = Object.freeze(
  Object.fromEntries(
    INDEX_THRESHOLD_WINDOWS.map((window) => [window.key, window.color]),
  ),
);

export const INDEX_THRESHOLD_TOUCH_TOLERANCE = 1.005;

/** User-facing horizon labels (12m → 1Y in UI and email). */
export const INDEX_LOW_DISPLAY_LABELS = Object.freeze({
  ...INDEX_THRESHOLD_LABELS,
  '12m': '1Y',
});

export function createEmptyIndexThresholds() {
  return Object.fromEntries(INDEX_THRESHOLD_KEYS.map((key) => [key, null]));
}

export function getIndexThresholdWindow(key) {
  return INDEX_THRESHOLD_WINDOWS.find((window) => window.key === key) || null;
}

/**
 * Display label for a rolling-low horizon key (e.g. `1m`, `12m` → `1Y`).
 * @param {string|null|undefined} touchedKey
 */
export function formatIndexLowHorizonLabel(touchedKey) {
  if (!touchedKey) return null;
  return INDEX_LOW_DISPLAY_LABELS[touchedKey] ?? touchedKey;
}

/**
 * Rolling-low event copy (e.g. `1m Low`, `1Y Low`, `Above lows`).
 * Distinct from signal status (Green / Red / Gray).
 * @param {string|null|undefined} touched
 */
export function formatIndexLowSummary(touched) {
  if (!touched) return 'Above lows';
  const label = formatIndexLowHorizonLabel(touched);
  return `${label} Low`;
}

/**
 * Prefer `touched` when present; normalize legacy stored summaries.
 * @param {{ summary?: string|null, touched?: string|null }} doc
 */
export function resolveIndexLowSummary({ summary, touched } = {}) {
  if (touched != null && touched !== '') {
    return formatIndexLowSummary(touched);
  }
  if (!summary) return formatIndexLowSummary(null);
  const legacy = /^Touched\s+(\S+)/i.exec(summary);
  if (legacy) return formatIndexLowSummary(legacy[1]);
  if (summary === 'No threshold touch') return formatIndexLowSummary(null);
  return summary;
}
