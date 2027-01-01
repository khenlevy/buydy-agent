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

/**
 * `calculatePercentileRank` for many values against one sorted array: the same results, with
 * the unique values built once and each value found by binary search instead of a full scan.
 *
 * @param {number[]} sortedArray ascending
 * @returns {(value: number) => number|null}
 */
export function percentileRanker(sortedArray) {
  if (!Array.isArray(sortedArray) || sortedArray.length < 2) return () => null;
  const unique = [];
  for (const v of sortedArray)
    if (unique.length === 0 || unique[unique.length - 1] !== v) unique.push(v);
  // Set semantics: a NaN or an unsorted input falls back to the reference implementation.
  const sorted = unique.every(
    (v, i) => !Number.isNaN(v) && (i === 0 || unique[i - 1] < v),
  );
  if (!sorted) return (value) => calculatePercentileRank(value, sortedArray);
  const size = unique.length;
  return (value) => {
    if (value === null || value === undefined || isNaN(value)) return null;
    if (size === 1) return null;
    if (size === 2) {
      if (sortedArray.length < 5) return null;
      return value === unique[0] ? 0.0 : 1.0;
    }
    let lo = 0;
    let hi = size - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (unique[mid] === value) return mid / (size - 1);
      if (unique[mid] < value) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1 / (size - 1);
  };
}
