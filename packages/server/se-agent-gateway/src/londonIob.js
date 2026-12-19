/**
 * EODHD `0…LSE` tickers are London international lines. IBKR search returns the
 * home listing (Stockholm, Brussels, Frankfurt) and no LSE contract. They stay
 * off the research walk so the model does not open a case that cannot be bought.
 *
 * @param {unknown} symbol
 */
export function isLondonInternationalBoardSymbol(symbol) {
  const raw = String(symbol || "")
    .trim()
    .toUpperCase();
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return false;
  const ticker = raw.slice(0, dot);
  const exchange = raw.slice(dot + 1);
  return exchange === "LSE" && /^0[A-Z0-9]+$/.test(ticker);
}

/**
 * Brazilian receipts of foreign shares end in 34 (`NIKE34.SA`). IBKR search returns no contract for
 * them, by ticker or ISIN (29 of 29 read live on 2026-12-17).
 *
 * @param {unknown} symbol
 */
export function isBrazilianReceiptSymbol(symbol) {
  return /^[A-Z0-9]{4}34\.SA$/.test(
    String(symbol || "")
      .trim()
      .toUpperCase()
  );
}

/** A line IBKR does not list, known from the symbol alone, so it never costs a research slot. */
export function isIbkrUnlistedLine(symbol) {
  return isLondonInternationalBoardSymbol(symbol) || isBrazilianReceiptSymbol(symbol);
}
