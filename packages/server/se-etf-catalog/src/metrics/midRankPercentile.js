/**
 * Mid-rank percentile math for label-context ETF peer groups.
 * Used by syncEtfLabelPercentiles job and ETF heatmap UI.
 */

/**
 * @param {number} value
 * @param {number[]} peerValues
 * @returns {number|null}
 */
export function calculateMidRankPercentile(value, peerValues) {
  if (value == null || !Number.isFinite(value)) return null;
  const valid = peerValues.filter((v) => v != null && Number.isFinite(v));
  if (valid.length < 2) return null;

  const less = valid.filter((v) => v < value).length;
  const equal = valid.filter((v) => v === value).length;
  return (less + 0.5 * equal) / valid.length;
}

/**
 * @param {number[]} values
 */
export function averageRaw(values) {
  const valid = values.filter((v) => v != null && Number.isFinite(v));
  if (!valid.length) return { mean: null, nValid: 0 };
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return { mean: sum / valid.length, nValid: valid.length };
}

/**
 * Absolute rank where 1 = highest raw value.
 * @param {number} value
 * @param {{ symbol: string, value: number }[]} peers
 */
export function calculateAbsoluteRank(value, peers) {
  if (value == null || !Number.isFinite(value)) return null;
  const sorted = [...peers].sort((a, b) => b.value - a.value);
  let rank = 1;
  let lastValue = null;

  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i].value;
    if (lastValue != null && v !== lastValue) {
      rank = i + 1;
    }
    lastValue = v;
    if (v === value) return rank;
  }
  return null;
}

/**
 * Label-level aggregates and per-symbol mid-rank percentiles for one metric.
 * @param {{ symbol: string, value: number, rankingDirection?: string }[]} peers
 * @param {{ minPeers?: number }} [options]
 */
export function computeLabelMetricPercentiles(peers, options = {}) {
  const minPeers = options.minPeers ?? 5;
  const validPeers = peers.filter((p) => p.value != null && Number.isFinite(p.value));
  const { mean, nValid } = averageRaw(validPeers.map((p) => p.value));

  if (nValid < minPeers) {
    return {
      mean,
      nValid,
      skipped: true,
      bySymbol: {},
    };
  }

  const allSame = new Set(validPeers.map((p) => p.value)).size === 1;
  if (allSame) {
    return {
      mean,
      nValid,
      skipped: true,
      bySymbol: {},
    };
  }

  const peerValues = validPeers.map((p) => p.value);
  /** @type {Record<string, { percentileScore: number|null, absoluteRank: number|null, rawValue: number }>} */
  const bySymbol = {};

  for (const peer of validPeers) {
    bySymbol[peer.symbol] = {
      percentileScore: calculateMidRankPercentile(peer.value, peerValues),
      absoluteRank: calculateAbsoluteRank(peer.value, validPeers),
      rawValue: peer.value,
    };
  }

  return {
    mean,
    nValid,
    skipped: false,
    bySymbol,
    metadata: {
      peerValueMin: Math.min(...peerValues),
      peerValueMax: Math.max(...peerValues),
    },
  };
}
