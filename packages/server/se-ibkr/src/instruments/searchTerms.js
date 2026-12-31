import { upperTrim } from "../shared/text.js";

/** IBKR refuses a longer search text with HTTP 400. */
const MAX_SEARCH_LENGTH = 30;

/** `"BRK.B.US"` → `{ ticker: "BRK.B", exchange: "US" }`; no dot → empty exchange. */
export function splitBuydySymbol(buydySymbol) {
  const raw = upperTrim(buydySymbol);
  const dot = raw.lastIndexOf(".");
  return dot < 0
    ? { ticker: raw, exchange: "" }
    : { ticker: raw.slice(0, dot), exchange: raw.slice(dot + 1) };
}

/** The ticker, then (SEHK/Asian numeric tickers) the ticker without leading zeros. */
export function tickerTerms(ticker) {
  if (!ticker) return [];
  return /^0+\d+$/.test(ticker) ? [ticker, ticker.replace(/^0+/, "")] : [ticker];
}

/** IBKR writes a share class with a space (`BRK B`) or a dot (`MAERSK.B`). */
export function shareClassTerms(ticker) {
  if (!/[-.]/.test(ticker)) return [];
  return [ticker.replace(/[-.]/g, " "), ticker.replace(/-/g, ".")].filter((t) => t !== ticker);
}

/** A company name cut at a whole word to the length IBKR accepts. */
export function nameTerm(name) {
  const text = String(name || "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= MAX_SEARCH_LENGTH) return text;
  const cut = text.slice(0, MAX_SEARCH_LENGTH + 1);
  const space = cut.lastIndexOf(" ");
  return cut.slice(0, space > 0 ? space : MAX_SEARCH_LENGTH);
}
