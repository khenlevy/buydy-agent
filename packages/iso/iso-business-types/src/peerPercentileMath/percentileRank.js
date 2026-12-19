// Dense-rank percentile of one value inside a sorted peer array.

/**
 * Dense rank (1-based) of `value`: equal values share a rank. 0 when absent.
 *
 * @param {number} value
 * @param {number[]} sortedArray
 */
function denseRankOf(value, sortedArray) {
  let rank = 0;
  let uniqueRank = 0;
  let lastValue = null;
  for (const currentValue of sortedArray) {
    if (currentValue !== lastValue) {
      uniqueRank++;
      lastValue = currentValue;
    }
    if (currentValue === value) rank = uniqueRank;
  }
  return rank;
}

/**
 * Two distinct values: the lower one is 0, anything else is 1.
 * Null with fewer than 5 samples, where a split says nothing.
 *
 * @param {number} value
 * @param {Set<number>} uniqueValues
 * @param {number} sampleCount
 */
function binaryPercentile(value, uniqueValues, sampleCount) {
  if (sampleCount < 5) return null;
  const sortedUnique = [...uniqueValues].sort((a, b) => a - b);
  return value === sortedUnique[0] ? 0.0 : 1.0;
}

/**
 * Calculate percentile rank for a value in a sorted array using dense ranking.
 * Null for fewer than 2 samples, a missing value, or no spread.
 *
 * @param {number} value
 * @param {number[]} sortedArray
 * @returns {number|null}
 */
export function calculatePercentileRank(value, sortedArray) {
  if (!Array.isArray(sortedArray) || sortedArray.length < 2) return null;
  if (value === null || value === undefined || isNaN(value)) return null;

  const uniqueValues = new Set(sortedArray);
  if (uniqueValues.size === 1) return null;
  if (uniqueValues.size === 2) {
    return binaryPercentile(value, uniqueValues, sortedArray.length);
  }
  return (denseRankOf(value, sortedArray) - 1) / (uniqueValues.size - 1);
}
