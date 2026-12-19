function supportsSubLotLimitOrder(rules = {}) {
  return (
    Number(rules.fraqInt) > 0 &&
    Array.isArray(rules.fraqTypes) &&
    rules.fraqTypes.some((type) => String(type || "").toLowerCase() === "limit")
  );
}

/**
 * Board-lot rules from IBKR `info-and-rules`: `sizeIncrement` (lot) and `sizeMin`/`minSize`.
 * On SMART US/CA equities IBKR sets `sizeIncrement: 100` as the UI round-lot stepper while
 * `fraqInt > 0` + `fraqTypes` ("limit") allow odd-lot/sub-lot limit orders; whole-share OER
 * discipline keeps `lotSize = 1` unless `sizeMin`/`minSize` requires more.
 *
 * @param {object} rules
 * @returns {{ lotSize: number, minSize: number }}
 */
export function resolveContractLotRules(rules = {}) {
  const rawLot = Math.max(1, Math.trunc(Number(rules.sizeIncrement) || 1));
  const lotSize = supportsSubLotLimitOrder(rules) ? 1 : rawLot;
  const explicitMin = Math.trunc(Number(rules.sizeMin ?? rules.minSize) || 0);
  const minSize = Math.max(lotSize, explicitMin);
  return { lotSize, minSize };
}

/** Explicit positive share cap from options, or null when none was configured. */
export function explicitShareCap(maxSharesPerOrder) {
  const cap = Number(maxSharesPerOrder);
  return Number.isFinite(cap) && cap > 0 ? cap : null;
}
