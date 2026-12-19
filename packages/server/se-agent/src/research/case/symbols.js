import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { upperText } from "../../shared/text.js";

/** Trimmed upper-case symbol, or null when blank. */
export function upperSymbol(value) {
  return upperText(value) || null;
}

/**
 * Upper-cased, non-blank symbols from any iterable.
 *
 * @param {Iterable<unknown>|null|undefined} items
 * @returns {Set<string>}
 */
export function upperSymbolSet(items) {
  return new Set(Array.from(items || [], (item) => upperSymbol(item)).filter(Boolean));
}

/** A Set is used as given; any other iterable is upper-cased first. */
export function asExcludeSet(exclude) {
  return exclude instanceof Set ? exclude : upperSymbolSet(exclude);
}

/** The catalog knows the venue and it is open now. Unknown venues count as closed. */
export function isOpenSession(session) {
  return Boolean(session?.known && session.isOpen === true);
}

export function symbolIsOpen(symbol, now) {
  return isOpenSession(symbolExchangeSession(symbol, now));
}

/**
 * Keep the first copy of each truthy symbol, skipping excluded ones.
 *
 * @param {Iterable<string>} symbols
 * @param {Set<string>|null} [exclude]
 * @returns {string[]}
 */
export function uniqueSymbols(symbols, exclude = null) {
  const out = [];
  const seen = new Set();
  for (const symbol of symbols) {
    if (!symbol || seen.has(symbol) || exclude?.has(symbol)) continue;
    seen.add(symbol);
    out.push(symbol);
  }
  return out;
}

/**
 * Split symbols into open and shut venues, upper-cased, keeping order.
 *
 * @param {unknown[]} symbols
 * @param {Date} now
 */
export function splitBySession(symbols, now) {
  const open = [];
  const shut = [];
  for (const raw of symbols || []) {
    const symbol = upperSymbol(raw);
    if (!symbol) continue;
    if (symbolIsOpen(symbol, now)) open.push(symbol);
    else shut.push(symbol);
  }
  return { open, shut };
}
