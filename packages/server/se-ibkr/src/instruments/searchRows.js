import { BUYDY_TO_IBKR_EXCHANGE_MAP } from "../config.js";
import { upperTrim } from "../shared/text.js";

/** Reads the rows of IBKR's `/iserver/secdef/search`: contract id, ticker, company, venues. */

/** Parse an IBKR conid (`799352416` or `"799352416@TPEX"`) into a positive integer, or null. */
export function parseIbkrConid(rawConid) {
  if (typeof rawConid === "number") {
    return Number.isSafeInteger(rawConid) && rawConid > 0 ? rawConid : null;
  }
  if (typeof rawConid !== "string") return null;
  const head = rawConid.trim().split("@")[0];
  if (!/^\d+$/.test(head)) return null;
  const parsed = Number(head);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Ticker without punctuation or leading zeros: `BRK-B`, `BRK.B`, `BRK/B` and `BRK B` are one. */
export function comparableTicker(text) {
  return upperTrim(text)
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^0+(?=\d)/, "");
}

/** `6121 STK@TPEX` rows put the ticker in the header and `STK` in `symbol`. */
export function rowTicker(row) {
  const symbol = upperTrim(row?.symbol);
  return symbol === "STK" ? String(row?.companyHeader || "").split(" ")[0] : symbol;
}

/** Company name of a row: `CVS HEALTH CORP (NYSE)` → `CVS HEALTH CORP`. */
export function rowCompanyName(row) {
  return String(row?.companyName || row?.companyHeader || "")
    .replace(/\s*\([^()]*\)\s*$/, "")
    .trim();
}

/**
 * A ticker search also returns other companies whose name starts with the ticker. Only the row
 * with this exact ticker counts: BBVA's `BOY` once resolved to Boyd Group, and `ET` to Eaton.
 */
export function carriesTicker(row, ticker) {
  const shown = rowTicker(row);
  return !shown || comparableTicker(shown) === comparableTicker(ticker);
}

/** Drops event/forecast contracts and anything whose sections list no STK/ETF. */
function isEquityRow(row) {
  const text = upperTrim(
    `${row?.companyHeader || ""} ${row?.companyName || ""} ${row?.description || ""}`
  );
  if (text.includes("FORECASTX") || text.includes("EVENT")) return false;
  if (!Array.isArray(row?.sections) || !row.sections.length) return true;
  return row.sections.some((section) => ["STK", "ETF"].includes(upperTrim(section?.secType)));
}

export function equityRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter(isEquityRow);
}

/** IBKR venue codes of a Buydy exchange suffix; empty when the exchange is not mapped. */
export function ibkrVenues(buydyExchange) {
  return BUYDY_TO_IBKR_EXCHANGE_MAP[buydyExchange] || [];
}

/** `FWB2`, `IBIS2` and `SWB2` are second segments of the same exchange. */
export function namesExchange(venues, expected) {
  return venues.some((venue) => expected.includes(venue) || expected.includes(venue.slice(0, -1)));
}

/**
 * Venues a row names: `NAME (VENUE)`, `1234@VENUE`, `description`, and its sections. The company
 * name is left out: `IBM` is not a Madrid (`BM`) listing.
 */
export function rowVenues(row) {
  const header = String(row?.companyHeader || "");
  const texts = [
    /\(([^()]+)\)\s*$/.exec(header)?.[1],
    ...[header, row?.companyName, row?.conid].map((text) => String(text || "").split("@")[1]),
    row?.description,
    ...(Array.isArray(row?.sections) ? row.sections.map((section) => section?.exchange) : []),
  ];
  return texts.flatMap((text) =>
    upperTrim(text)
      .split(/[^A-Z0-9.]+/)
      .filter(Boolean)
  );
}

/**
 * First row on a Buydy exchange, or null.
 *
 * @param {unknown} rows
 * @param {string} buydyExchange
 * @param {string|null} [ticker] set for a ticker search: the row must carry this ticker
 */
export function pickSecdefCandidate(rows, buydyExchange, ticker = null) {
  const candidates = equityRows(rows).filter((row) => ticker == null || carriesTicker(row, ticker));
  const expected = ibkrVenues(buydyExchange);
  if (!expected.length) return candidates[0] || null;
  return candidates.find((row) => namesExchange(rowVenues(row), expected)) || null;
}
