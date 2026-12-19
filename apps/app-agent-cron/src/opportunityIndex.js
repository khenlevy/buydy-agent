import { openExchangesByClose, STOCK_EXCHANGE_SESSION_DEFS } from "@buydy/iso-opening-hours";

const COLLECTION = "agent_opportunity_index";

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
 * Main-listing stock rows for the soonest open exchange, plus that exchange's eligible buyback ETFs.
 * A missing database or a closed tape returns an empty list.
 *
 * @param {{ collection: Function }|null|undefined} db
 * @param {Date} [now]
 */
export async function loadOpportunityIndex(db, now = new Date()) {
  if (!db || typeof db.collection !== "function") return [];
  // The soonest-closing venue, and any that close the same minute (Tokyo and Seoul both
  // close 06:30 UTC): one of them must not hide the other.
  const open = openExchangesByClose(now);
  if (!open.length) return [];
  const first = open[0].minutesUntilClose;
  const exchanges = [
    ...new Set(open.filter((v) => v.minutesUntilClose === first).flatMap(indexExchangeKeys)),
  ];
  const col = db.collection(COLLECTION);
  // A duplicate listing of a multi-listed company stays out: only its main listing is a
  // candidate. Docs written before the field have no flag and stay in.
  const stocks = await col
    .find({ assetType: "STOCK", exchange: { $in: exchanges }, isPrimaryListing: { $ne: false } })
    .toArray();
  const etfs = await col
    .find({
      assetType: "ETF",
      archetype: "BUYBACK_ETF_DISLOCATION",
      buyBarEligible: true,
      exchange: { $in: exchanges },
    })
    .sort({ rankScore: -1 })
    .limit(5)
    .toArray();
  return [...(Array.isArray(stocks) ? stocks : []), ...(Array.isArray(etfs) ? etfs : [])];
}

/**
 * Stored dossier lines for one symbol. The loaded page is checked first.
 *
 * @param {{ collection: Function }|null|undefined} db
 * @param {object[]} docs
 * @param {string} symbol
 */
export async function dossierLinesForSymbol(db, docs, symbol) {
  const key = symbolKey(symbol);
  const loaded = (Array.isArray(docs) ? docs : []).find((row) => symbolKey(row?.symbol) === key);
  if (Array.isArray(loaded?.dossierLines) && loaded.dossierLines.length) return loaded.dossierLines;
  if (!key || !db || typeof db.collection !== "function") return [];
  const doc = await db.collection(COLLECTION).findOne({ symbol: key });
  return Array.isArray(doc?.dossierLines) ? doc.dossierLines : [];
}
