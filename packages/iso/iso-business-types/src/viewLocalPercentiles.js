/**
 * Mid-rank percentiles among the companies currently in a heatmap view.
 * Used when sector/industry peers are the wrong comparison set (allied lists).
 */

function numericRaw(value) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {number} value
 * @param {number[]} peerValues
 * @returns {number|null}
 */
export function calculateViewMidRankPercentile(value, peerValues) {
  if (value == null || !Number.isFinite(value)) return null;
  if (!Array.isArray(peerValues)) return null;
  const valid = peerValues.filter((v) => v != null && Number.isFinite(v));
  if (valid.length < 2) return null;
  const less = valid.filter((v) => v < value).length;
  const equal = valid.filter((v) => v === value).length;
  return (less + 0.5 * equal) / valid.length;
}

/**
 * Replace `percentiles[metricKey]` with mid-rank vs other rows' `raw[metricKey]`.
 * Leaves a key unchanged when fewer than two numeric raw values exist.
 *
 * @param {Array<{ symbol?: string, raw?: object, percentiles?: object }>} companies
 * @param {string[]} metricKeys
 * @returns {typeof companies}
 */
export function overlayViewLocalPercentiles(companies, metricKeys = []) {
  if (!Array.isArray(companies) || companies.length < 2) {
    return companies;
  }
  const keys = (Array.isArray(metricKeys) ? metricKeys : []).filter(
    (key) => typeof key === 'string' && key,
  );
  if (keys.length === 0) {
    return companies;
  }

  const peersByMetric = {};
  for (const key of keys) {
    peersByMetric[key] = companies
      .map((company) => numericRaw(company?.raw?.[key]))
      .filter((value) => value != null);
  }

  return companies.map((company) => {
    const nextPercentiles = { ...(company.percentiles || {}) };
    let changed = false;
    for (const key of keys) {
      const raw = numericRaw(company?.raw?.[key]);
      const local = calculateViewMidRankPercentile(raw, peersByMetric[key]);
      if (local == null) continue;
      if (nextPercentiles[key] !== local) {
        nextPercentiles[key] = local;
        changed = true;
      }
    }
    if (!changed) return company;
    return { ...company, percentiles: nextPercentiles };
  });
}
