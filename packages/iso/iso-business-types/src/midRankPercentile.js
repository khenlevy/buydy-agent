/**
 * Mid-rank percentiles: the share of peers below a value plus half of those equal to it.
 * The one implementation for ETF label peer groups (job and heatmap) and for heatmap views
 * ranked among the companies on screen (viewLocalPercentiles.js).
 */

function finiteValues(values) {
  return Array.isArray(values)
    ? values.filter((v) => v != null && Number.isFinite(v))
    : [];
}

/**
 * @param {number} value
 * @param {number[]} peerValues
 * @returns {number|null} 0–1, null with fewer than two numeric peers
 */
export function calculateMidRankPercentile(value, peerValues) {
  if (value == null || !Number.isFinite(value)) return null;
  const valid = finiteValues(peerValues);
  if (valid.length < 2) return null;
  let less = 0;
  let equal = 0;
  for (const v of valid) {
    if (v < value) less += 1;
    else if (v === value) equal += 1;
  }
  return (less + 0.5 * equal) / valid.length;
}

/**
 * @param {number[]} values
 * @returns {{ mean: number|null, nValid: number }}
 */
export function averageRaw(values) {
  const valid = finiteValues(values);
  if (!valid.length) return { mean: null, nValid: 0 };
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return { mean: sum / valid.length, nValid: valid.length };
}

/**
 * Competition rank where 1 = highest raw value (ties share the best rank: 1, 1, 3).
 * @param {number} value
 * @param {{ symbol: string, value: number }[]} peers
 * @returns {number|null} null when no peer has this value
 */
export function calculateAbsoluteRank(value, peers) {
  if (value == null || !Number.isFinite(value) || !Array.isArray(peers))
    return null;
  let higher = 0;
  let found = false;
  for (const peer of peers) {
    if (peer.value > value) higher += 1;
    else if (peer.value === value) found = true;
  }
  return found ? higher + 1 : null;
}

/**
 * Label-level aggregates and per-symbol mid-rank percentiles for one metric, from one sort.
 * @param {{ symbol: string, value: number }[]} peers
 * @param {{ minPeers?: number }} [options]
 */
export function computeLabelMetricPercentiles(peers, options = {}) {
  const minPeers = options.minPeers ?? 5;
  const validPeers = peers.filter(
    (p) => p.value != null && Number.isFinite(p.value),
  );
  const { mean, nValid } = averageRaw(validPeers.map((p) => p.value));

  if (nValid < minPeers || new Set(validPeers.map((p) => p.value)).size === 1) {
    return { mean, nValid, skipped: true, bySymbol: {} };
  }

  const ascending = validPeers.map((p) => p.value).sort((a, b) => a - b);
  /** Lowest index of each value in `ascending`, and how many peers hold it. */
  const stats = new Map();
  ascending.forEach((v, i) => {
    const entry = stats.get(v);
    if (entry) entry.count += 1;
    else stats.set(v, { first: i, count: 1 });
  });

  /** @type {Record<string, { percentileScore: number, absoluteRank: number, rawValue: number }>} */
  const bySymbol = {};
  for (const peer of validPeers) {
    const { first, count } = stats.get(peer.value);
    bySymbol[peer.symbol] = {
      percentileScore: (first + 0.5 * count) / nValid,
      absoluteRank: nValid - first - count + 1,
      rawValue: peer.value,
    };
  }

  return {
    mean,
    nValid,
    skipped: false,
    bySymbol,
    metadata: {
      peerValueMin: ascending[0],
      peerValueMax: ascending[ascending.length - 1],
    },
  };
}
