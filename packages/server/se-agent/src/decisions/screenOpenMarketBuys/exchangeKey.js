// Upper-case exchange code from exchange text, or from a symbol's catalog session.
import { exchangeLabel, symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { upperText } from "../../shared/text.js";

/** Catalog exchange code for a suffix or code; the input itself when the catalog has none. */
export function exchangeKey(exchange) {
  const label = exchangeLabel(exchange).exchange || exchange;
  return upperText(label);
}

/** Exchange code of a known session for `symbol`; "" when unknown. */
export function companyExchange(symbol, now) {
  const session = symbolExchangeSession(symbol, now);
  if (!session.known || !session.exchange) return "";
  return exchangeKey(session.exchange);
}
