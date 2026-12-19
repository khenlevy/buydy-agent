/** Market session filter values for heatmap rows (exchange open/closed). */
export const MARKET_SESSION_OPEN = 'open';
export const MARKET_SESSION_CLOSED = 'closed';

export const DEFAULT_MARKET_SESSION_FILTER = Object.freeze([
  MARKET_SESSION_OPEN,
  MARKET_SESSION_CLOSED,
]);

/**
 * @param {unknown} raw
 * @returns {('open' | 'closed')[]}
 */
export function normalizeMarketSessionFilter(raw) {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_MARKET_SESSION_FILTER];
  }
  const selected = [
    ...new Set(
      raw.filter(
        (value) =>
          value === MARKET_SESSION_OPEN || value === MARKET_SESSION_CLOSED,
      ),
    ),
  ];
  return selected.length
    ? /** @type {('open'|'closed')[]} */ (selected)
    : [...DEFAULT_MARKET_SESSION_FILTER];
}

/** True when the filter narrows rows (not both open and closed selected). */
export function isMarketSessionFilterActive(raw) {
  const selected = normalizeMarketSessionFilter(raw);
  return !(
    selected.includes(MARKET_SESSION_OPEN) &&
    selected.includes(MARKET_SESSION_CLOSED)
  );
}

/**
 * @param {('open'|'closed')[]} current
 * @param {'open'|'closed'} session
 * @returns {('open'|'closed')[]}
 */
export function toggleMarketSessionFilter(current, session) {
  const selected = normalizeMarketSessionFilter(current);
  const has = selected.includes(session);
  if (has && selected.length === 1) {
    return selected;
  }
  if (has) {
    return selected.filter((value) => value !== session);
  }
  return normalizeMarketSessionFilter([...selected, session]);
}
