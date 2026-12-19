/**
 * Mathematical utility functions for isomorphic use
 */

/**
 * Calculate geometric mean of an array of positive numbers
 * @param {number[]} values - Array of positive numbers
 * @param {number|null} defaultValue - Default value if array is empty or contains no positive numbers
 * @returns {number|null} Geometric mean or defaultValue
 */
export function geometricMean(values = [], defaultValue = null) {
  const filtered = values
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0);

  if (filtered.length === 0) {
    return defaultValue;
  }

  const logSum = filtered.reduce((acc, value) => acc + Math.log(value), 0);
  return Math.exp(logSum / filtered.length);
}

/**
 * Calculate standard deviation of an array of numbers
 * @param {number[]} values - Array of numbers
 * @returns {number} Standard deviation (0 if array is empty)
 */
export function standardDeviation(values = []) {
  const filtered = values.filter((v) => Number.isFinite(v));
  if (filtered.length === 0) {
    return 0;
  }

  const mean = filtered.reduce((sum, val) => sum + val, 0) / filtered.length;
  const variance =
    filtered.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) /
    filtered.length;
  return Math.sqrt(variance);
}

/**
 * Calculate quartiles (Q1, Q3) and IQR for outlier detection
 * @param {number[]} sortedArray - Sorted array of numbers
 * @returns {Object|null} Object with q1, q3, iqr, lowerBound, upperBound or null if invalid
 */
export function calculateIQR(sortedArray) {
  if (!Array.isArray(sortedArray) || sortedArray.length === 0) {
    return null;
  }

  const n = sortedArray.length;
  const q1Index = Math.floor(n * 0.25);
  const q3Index = Math.floor(n * 0.75);

  const q1 = sortedArray[q1Index];
  const q3 = sortedArray[q3Index];
  const iqr = q3 - q1;

  if (iqr <= 0 || !Number.isFinite(q1) || !Number.isFinite(q3)) {
    return null;
  }

  return {
    q1,
    q3,
    iqr,
    lowerBound: q1 - 1.5 * iqr,
    upperBound: q3 + 1.5 * iqr,
  };
}

/**
 * Detect outliers using IQR method
 * @param {number[]} values - Array of numbers
 * @returns {Object} Object with {values: cleaned array, outliers: array of outlier indices, stats: IQR stats}
 */
export function detectOutliers(values = []) {
  const validValues = values
    .map((v, i) => ({ value: Number(v), index: i }))
    .filter((item) => Number.isFinite(item.value));

  if (validValues.length < 4) {
    return {
      values: validValues.map((item) => item.value),
      outliers: [],
      stats: null,
    };
  }

  const sorted = [...validValues].sort((a, b) => a.value - b.value);
  const sortedValues = sorted.map((item) => item.value);
  const iqrStats = calculateIQR(sortedValues);

  if (!iqrStats) {
    return {
      values: validValues.map((item) => item.value),
      outliers: [],
      stats: null,
    };
  }

  const outliers = [];
  validValues.forEach((item) => {
    if (item.value < iqrStats.lowerBound || item.value > iqrStats.upperBound) {
      outliers.push(item.index);
    }
  });

  return {
    values: validValues.map((item) => item.value),
    outliers,
    stats: iqrStats,
  };
}

/**
 * Cap each item's numeric value to IQR bounds (peer outlier soft-cap).
 * @template {Record<string, unknown> & { value: number }} T
 * @param {T[]} items
 * @param {{ getValue?: (item: T) => number }} [options]
 * @returns {Array<T & { wasCapped: boolean }>}
 */
export function capItemsByIQR(items, options = {}) {
  const getValue = options.getValue ?? ((item) => item.value);
  if (!Array.isArray(items) || items.length < 4) {
    return items.map((item) => ({ ...item, wasCapped: false }));
  }

  const sortedValues = [...items]
    .map((item) => getValue(item))
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);

  const iqrStats = calculateIQR(sortedValues);
  if (!iqrStats || iqrStats.iqr <= 0) {
    return items.map((item) => ({ ...item, wasCapped: false }));
  }

  const { lowerBound, upperBound } = iqrStats;

  return items.map((item) => {
    const originalValue = getValue(item);
    if (!Number.isFinite(originalValue)) {
      return { ...item, wasCapped: false };
    }

    let cappedValue = originalValue;
    if (originalValue < lowerBound) cappedValue = lowerBound;
    else if (originalValue > upperBound) cappedValue = upperBound;

    return {
      ...item,
      value: cappedValue,
      wasCapped: cappedValue !== originalValue,
    };
  });
}

/**
 * Safe division with default value
 * @param {number} numerator - Numerator
 * @param {number} denominator - Denominator
 * @param {number} defaultValue - Default value if division is invalid
 * @returns {number} Result of division or defaultValue
 */
export function safeDiv(numerator, denominator, defaultValue = 0) {
  const num = Number(numerator);
  const den = Number(denominator);
  if (
    !Number.isFinite(num) ||
    !Number.isFinite(den) ||
    Math.abs(den) < Number.EPSILON
  ) {
    return defaultValue;
  }
  return num / den;
}

/**
 * Clamp a value between min and max
 * @param {number} value - Value to clamp
 * @param {number} min - Minimum value
 * @param {number} max - Maximum value
 * @returns {number} Clamped value
 */
export function clamp(value, min = -Infinity, max = Infinity) {
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  return Math.max(min, Math.min(max, num));
}

/**
 * Check if a value is a positive finite number
 * @param {any} value - Value to check
 * @returns {boolean} True if value is positive and finite
 */
export function isPositiveNumber(value) {
  return Number.isFinite(value) && value > 0;
}

/**
 * Sum of array values (non-finite treated as 0)
 * @param {number[]} values - Array of numbers
 * @returns {number} Sum
 */
export function sum(values = []) {
  return values.reduce((acc, val) => acc + (Number.isFinite(val) ? val : 0), 0);
}

/**
 * Average of finite values in array
 * @param {number[]} values - Array of numbers
 * @returns {number} Average (0 if no finite values)
 */
export function average(values = []) {
  const filtered = values.filter((v) => Number.isFinite(v));
  return filtered.length === 0 ? 0 : sum(filtered) / filtered.length;
}

/**
 * Trimmed mean - average after removing extreme values
 * @param {number[]} values - Array of numbers
 * @param {number} trimFraction - Fraction to trim from each end (0 to 0.49)
 * @returns {number} Trimmed mean
 */
export function trimmedMean(values = [], trimFraction = 0.1) {
  const filtered = values.filter((v) => Number.isFinite(v));
  if (filtered.length === 0) {
    return 0;
  }

  const fraction = clamp(trimFraction, 0, 0.49);
  const sorted = [...filtered].sort((a, b) => a - b);
  const trimCount = Math.floor(sorted.length * fraction);
  const trimmed = sorted.slice(trimCount, sorted.length - trimCount);

  if (trimmed.length === 0) {
    return average(sorted);
  }

  return average(trimmed);
}

/**
 * Simple CAGR: (end/start)^(1/periods) - 1
 * @param {number} startValue - Starting value
 * @param {number} endValue - Ending value
 * @param {number} periods - Number of periods (e.g. years)
 * @param {number|null} defaultValue - Default if invalid
 * @returns {number|null} CAGR as decimal (e.g. 0.1 for 10%)
 */
export function cagrSimple(startValue, endValue, periods, defaultValue = null) {
  const s = Number(startValue);
  const e = Number(endValue);
  const p = Number(periods);
  if (
    !Number.isFinite(s) ||
    !Number.isFinite(e) ||
    !Number.isFinite(p) ||
    p <= 0 ||
    s <= 0 ||
    e <= 0
  ) {
    return defaultValue;
  }
  const ratio = e / s;
  const result = Math.pow(ratio, 1 / p) - 1;
  return Number.isFinite(result) ? result : defaultValue;
}
