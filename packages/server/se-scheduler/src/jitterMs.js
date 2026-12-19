/**
 * @param {number} min
 * @param {number} max
 */
function randomBetween(min, max) {
  return Math.floor(min + Math.random() * (max - min));
}

/**
 * baseMs plus or minus jitterPct percent. The result is at least 1.
 * @param {number} baseMs
 * @param {number} [jitterPct] default 15. Zero means no jitter.
 */
export function jitterMs(baseMs, jitterPct = 15) {
  const pct = jitterPct;
  const maxDelta = Math.floor(baseMs * (pct / 100));
  const delta = randomBetween(-maxDelta, maxDelta);
  return Math.max(1, baseMs + delta);
}
