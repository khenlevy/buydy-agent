// OTC test on normalized (upper-case) text: a pink-sheet / OTC venue, or a five-letter US ticker ending F or Y.
const OTC_VENUE = /(PINK|OTC|GREY|OTCM)/;
const OTC_US_TICKER = /^[A-Z]{4}[FY]\.US$/;

/**
 * @param {string} symbol Upper-case symbol.
 * @param {string} exchange Upper-case exchange or venue text.
 */
export function isOtcSymbolOrVenue(symbol, exchange) {
  if (OTC_VENUE.test(exchange)) return true;
  return OTC_US_TICKER.test(symbol);
}
