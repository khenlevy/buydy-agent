/** Evaluate one label match rule against a match context: value operators + named theme matchers. */
import { matchesLeveragedOrInverse } from "../etfLeveragedLabel.js";
import { matchesOptionsBasedEtf } from "../etfOptionsLabel.js";
import { matchesMajorIndexLike } from "../etfMajorIndexLabel.js";
import {
  matchesBitcoinTheme,
  matchesBlockchainTheme,
  matchesCryptoOrBlockchain,
  matchesEthereumTheme,
} from "../etfCryptoLabel.js";
import { matchesCloEtf } from "../etfCloLabel.js";
import { matchesRareEarthEtf, matchesRareMetalsEtf } from "../etfRareMineralsLabel.js";

/** `list` includes `cell`, by identity or by finite numeric equality. @param {unknown} list @param {unknown} cell */
function listIncludesValue(list, cell) {
  if (!Array.isArray(list)) return false;
  if (list.includes(cell)) return true;
  const cn = Number(cell);
  if (!Number.isFinite(cn)) return false;
  return list.some((item) => {
    const n = Number(item);
    return Number.isFinite(n) && n === cn;
  });
}

/** Both sides finite numbers and `test(cell, value)` holds. @param {(a: number, b: number) => boolean} test */
const numericOp = (test) => (cell, value) => {
  const c = Number(cell);
  const n = Number(value);
  return Number.isFinite(c) && Number.isFinite(n) && test(c, n);
};

/** Ops comparing `ctx[rule.field]` (cell) with `rule.value`. */
const VALUE_OPS = new Map([
  [
    "eq",
    (cell, value) =>
      cell != null &&
      value != null &&
      (String(cell).toLowerCase() === String(value).toLowerCase() ||
        Number(cell) === Number(value)),
  ],
  [
    "contains",
    (cell, value) =>
      cell != null &&
      value != null &&
      String(cell).toLowerCase().includes(String(value).toLowerCase()),
  ],
  ["gte", numericOp((c, n) => c >= n)],
  ["lte", numericOp((c, n) => c <= n)],
  ["gt", numericOp((c, n) => c > n)],
  ["lt", numericOp((c, n) => c < n)],
  ["in", (cell, value) => listIncludesValue(value, cell)],
]);

/** Ops delegating to a dedicated matcher over the whole context. */
const CONTEXT_MATCHERS = new Map([
  ["leveragedInverse", matchesLeveragedOrInverse],
  ["optionsBased", matchesOptionsBasedEtf],
  ["majorIndexLike", matchesMajorIndexLike],
  ["cryptoTheme", matchesCryptoOrBlockchain],
  ["bitcoinTheme", matchesBitcoinTheme],
  ["ethereumTheme", matchesEthereumTheme],
  ["blockchainTheme", matchesBlockchainTheme],
  ["cloTheme", matchesCloEtf],
  ["rareEarthTheme", matchesRareEarthEtf],
  ["rareMetalsTheme", matchesRareMetalsEtf],
]);

/**
 * Unknown ops, or a rule without `field`/`op`, never match.
 * @param {import('../etfLabelDefinitions.js').EtfLabelMatchRule} rule
 * @param {Record<string, unknown>} ctx
 */
export function evaluateMatchRule(rule, ctx) {
  const { field, op, value } = rule;
  if (!field || !op) return false;
  const valueOp = VALUE_OPS.get(op);
  if (valueOp) return valueOp(ctx[field], value);
  const matcher = CONTEXT_MATCHERS.get(op);
  return matcher ? matcher(ctx) : false;
}
