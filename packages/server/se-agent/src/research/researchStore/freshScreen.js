// Picks the screen to reuse among fresh ones (newest first): prefer one listing an open stock market.
import { hasOpenStockExchange } from "../researchCase.js";
import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";

function screenHasOpenStockSymbol(row, now) {
  const symbols = Array.isArray(row?.symbols) ? row.symbols : [];
  return symbols.some((sym) => {
    const session = symbolExchangeSession(sym, now);
    return session.known && session.isOpen === true && session.exchange !== "BYBIT";
  });
}

/** @param {Array<Record<string, unknown>>} rows fresh screens, newest first */
export function pickBestFreshScreen(rows, now) {
  if (!rows.length) return null;
  if (rows.length === 1 || !hasOpenStockExchange(now)) return rows[0];
  return rows.find((row) => screenHasOpenStockSymbol(row, now)) || rows[0];
}
