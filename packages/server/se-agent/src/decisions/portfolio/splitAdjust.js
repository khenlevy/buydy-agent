const CLEAN_SPLIT_PRICE_FACTORS = Object.freeze([2, 3, 4, 5, 1 / 2, 1 / 3, 1 / 4, 1 / 5]);
const CLEAN_SPLIT_TOLERANCE = 0.02;

function isCleanSplitPriceFactor(factor) {
  if (!(factor > 0)) return false;
  return CLEAN_SPLIT_PRICE_FACTORS.some(
    (target) => Math.abs(factor - target) / target <= CLEAN_SPLIT_TOLERANCE
  );
}

/**
 * Price multiplier for a split. `2/1` and `2:1` are share ratios, so the price
 * factor is `1/2`. A bare number is the share multiplier (EODHD `2.000000`).
 *
 * @param {unknown} raw
 * @returns {number|null}
 */
export function priceFactorFromSplit(raw) {
  if (raw == null || raw === "") return null;
  const text = String(raw).trim();
  const ratio = text.match(/^(\d+(?:\.\d+)?)\s*[/|:]\s*(\d+(?:\.\d+)?)$/);
  if (ratio) {
    const shares = Number(ratio[1]);
    const into = Number(ratio[2]);
    if (!(shares > 0) || !(into > 0)) return null;
    return into / shares;
  }
  const shares = Number(text);
  if (!(shares > 0)) return null;
  return 1 / shares;
}

function utcDay(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(`${date.toISOString().slice(0, 10)}T00:00:00.000Z`).getTime();
}

/**
 * Price factor to apply to a stop, target, and fair value when a clean split
 * is dated after the entry day. A price drop with no split date returns null.
 *
 * @param {object|null|undefined} splitsDividends
 * @param {string|Date|null|undefined} entryAt
 * @returns {number|null}
 */
export function splitPriceFactor(splitsDividends, entryAt) {
  if (!splitsDividends || entryAt == null || entryAt === "") return null;
  const entryDay = utcDay(entryAt);
  const splitDay = utcDay(splitsDividends.LastSplitDate || splitsDividends.lastSplitDate || null);
  if (entryDay == null || splitDay == null || !(splitDay > entryDay)) return null;
  const factor = priceFactorFromSplit(
    splitsDividends.LastSplitFactor ?? splitsDividends.lastSplitFactor
  );
  if (!isCleanSplitPriceFactor(factor)) return null;
  return factor;
}
