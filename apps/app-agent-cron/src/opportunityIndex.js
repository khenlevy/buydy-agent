import { openExchangesByClose, STOCK_EXCHANGE_SESSION_DEFS } from "@buydy/iso-opening-hours";

function symbolKey(symbol) {
  return String(symbol || "")
    .trim()
    .toUpperCase();
}

/**
 * Listing suffixes stored on the index for one open venue.
 * The session catalog prefers the code (`TSE`); symbol rows keep the suffix (`T`).
 *
 * @param {{ exchange?: string, exchangeCode?: string }|null|undefined} venue
 */
export function indexExchangeKeys(venue) {
  const code = String(venue?.exchangeCode || venue?.exchange || "").toUpperCase();
  const keys = new Set();
  if (venue?.exchange) keys.add(String(venue.exchange).toUpperCase());
  if (code) keys.add(code);
  if (!code) return [...keys];
  for (const [suffix, def] of Object.entries(STOCK_EXCHANGE_SESSION_DEFS)) {
    const defCode = String(def?.exchangeCode || suffix).toUpperCase();
    if (defCode === code) keys.add(String(suffix).toUpperCase());
  }
  return [...keys];
}

/**
 * Main-listing stock rows for the soonest open exchange, plus that exchange's eligible buyback ETFs,
 * read from the Buydy API. No market reader or a closed tape returns an empty list.
 *
 * @param {{ readOpportunityIndex?: Function }|null|undefined} market the API data provider
 * @param {Date} [now]
 */
export async function loadOpportunityIndex(market, now = new Date()) {
  if (typeof market?.readOpportunityIndex !== "function") return [];
  // The soonest-closing venue, and any that close the same minute (Tokyo and Seoul both
  // close 06:30 UTC): one of them must not hide the other.
  const open = openExchangesByClose(now);
  if (!open.length) return [];
  const first = open[0].minutesUntilClose;
  const exchanges = [
    ...new Set(open.filter((v) => v.minutesUntilClose === first).flatMap(indexExchangeKeys)),
  ];
  const docs = await market.readOpportunityIndex(exchanges);
  return Array.isArray(docs) ? docs : [];
}

/**
 * Stored dossier lines for one symbol. The loaded page is checked first.
 *
 * @param {{ readDossierLines?: Function }|null|undefined} market
 * @param {object[]} docs
 * @param {string} symbol
 */
export async function dossierLinesForSymbol(market, docs, symbol) {
  const key = symbolKey(symbol);
  const loaded = (Array.isArray(docs) ? docs : []).find((row) => symbolKey(row?.symbol) === key);
  if (Array.isArray(loaded?.dossierLines) && loaded.dossierLines.length) return loaded.dossierLines;
  if (!key || typeof market?.readDossierLines !== "function") return [];
  const lines = await market.readDossierLines(key);
  return Array.isArray(lines) ? lines : [];
}
