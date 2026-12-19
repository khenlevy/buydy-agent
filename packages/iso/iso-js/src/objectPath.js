/**
 * Read a nested property using a pre-split path (e.g. from dbField "a.b.c" → ["a","b","c"]).
 * @param {unknown} source - Root object (may be null/undefined)
 * @param {string[]} pathSegments - Keys in order
 * @returns {unknown} Value at path, or undefined if missing or traversal hits null/undefined
 */
export function getNestedValue(source, pathSegments) {
  if (!pathSegments?.length) {
    return source;
  }
  return pathSegments.reduce((acc, key) => {
    if (acc === null || acc === undefined) {
      return undefined;
    }
    return acc[key];
  }, source);
}

/**
 * Same as getNestedValue but accepts a dot-separated path string.
 * @param {unknown} source
 * @param {string} dotPath - e.g. "metrics.DividendYieldCurrent"
 * @returns {unknown}
 */
export function getNestedValueFromDotPath(source, dotPath) {
  if (dotPath == null || dotPath === '') {
    return source;
  }
  const segments = dotPath.split('.');
  return getNestedValue(source, segments);
}
