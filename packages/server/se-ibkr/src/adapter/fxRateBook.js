import { upperTrim } from "../shared/text.js";

/**
 * USD-per-unit FX rates learnt from the IBKR ledger and from order reference prices.
 * CNH and CNY are mirrored on every write. `map` is the raw Map, which
 * `mapIbkrTradeToFill` reads directly.
 */
export function createFxRateBook() {
  /** @type {Map<string, number>} */
  const map = new Map([["USD", 1]]);

  function set(currency, rate) {
    map.set(currency, rate);
    if (currency === "CNH") map.set("CNY", rate);
    if (currency === "CNY") map.set("CNH", rate);
  }

  /** Rate for `currency`, falling back to CNY for CNH; null when unknown or blank. */
  function lookup(currency) {
    if (!currency) return null;
    return map.get(currency) ?? (currency === "CNH" ? map.get("CNY") : null);
  }

  /** Copy positive `exchangerate` entries from a `/portfolio/{id}/ledger` body (skips BASE). */
  function ingestLedger(ledger) {
    if (!ledger || typeof ledger !== "object") return;
    for (const [currKey, entry] of Object.entries(ledger)) {
      const rate = Number(entry?.exchangerate);
      if (!currKey || currKey === "BASE" || !Number.isFinite(rate) || rate <= 0) continue;
      set(upperTrim(currKey), rate);
    }
  }

  return {
    map,
    set,
    lookup,
    ingestLedger,
    has: (currency) => map.has(currency),
  };
}
