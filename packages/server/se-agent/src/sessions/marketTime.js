import { decideCloseGuard } from "../decisions/evaluateEntryDecision.js";
import {
  exchangeRotation,
  minutesUntil,
  minutesUntilSymbolCloses,
  minutesUntilSymbolOpens,
  symbolExchangeSession,
} from "./exchangeSessions.js";

export { minutesUntil };

/** How early a market is prepared, in milliseconds. */
export const PREP_WINDOW_MS = 60 * 60 * 1000;

/** How close to the open the preset replaces the wide screen, in milliseconds. */
export const PREP_PAUSE_MS = 5 * 60 * 1000;

/**
 * One market clock. Unknown symbols report closed with null minute counts.
 *
 * @param {string} symbol
 * @param {Date} [at]
 */
export function marketClock(symbol, at = new Date()) {
  const session = symbolExchangeSession(symbol, at);
  const known = session.known === true;
  const isOpen = known && session.isOpen === true;
  return {
    symbol: session.symbol || String(symbol || "").toUpperCase(),
    exchange: session.exchange || null,
    isOpen,
    isClosed: known ? !isOpen : true,
    minutesToOpen: isOpen ? 0 : minutesUntilSymbolOpens(symbol, at),
    minutesToClose: isOpen ? minutesUntilSymbolCloses(symbol, at) : known ? 0 : null,
  };
}

/**
 * Close-guard decision for one symbol. Unknown symbols proceed.
 *
 * @param {string} symbol
 * @param {Date} [at]
 * @param {number} [thresholdMinutes]
 */
export function closeDecision(symbol, at = new Date(), thresholdMinutes) {
  return decideCloseGuard(marketClock(symbol, at).minutesToClose, thresholdMinutes);
}

/**
 * Open markets, soonest close first. Skips the 24/7 venue.
 *
 * @param {Date} [at]
 */
export function marketsBySoonestClose(at = new Date()) {
  const now = at instanceof Date ? at : new Date();
  return exchangeRotation(now)
    .open.filter((row) => row.exchange !== "BYBIT" && row.closesAt instanceof Date)
    .map((row) => ({ ...row, minutesToClose: minutesUntil(row.closesAt, now) }));
}

/**
 * Markets that open within the prep window. Soonest open first.
 *
 * @param {Date} [at]
 * @param {number} [leadMs]
 */
export function marketsInPrepWindow(at = new Date(), leadMs = PREP_WINDOW_MS) {
  const now = at instanceof Date ? at : new Date();
  const lead = Number.isFinite(leadMs) && leadMs > 0 ? leadMs : PREP_WINDOW_MS;
  return exchangeRotation(now).upcoming.filter((row) => {
    if (!row?.opensAt || row.exchange === "BYBIT") return false;
    const minutes = minutesUntil(row.opensAt, now);
    return minutes != null && minutes > 0 && minutes <= lead / 60_000;
  });
}

/**
 * True in the short pause around an already scheduled open.
 *
 * @param {{ opensAt?: Date|string }} market
 * @param {Date} [at]
 */
export function isInPrepPause(market, at = new Date()) {
  const opensAt =
    market?.opensAt instanceof Date ? market.opensAt : new Date(market?.opensAt || "");
  if (Number.isNaN(opensAt.getTime())) return false;
  const now = at instanceof Date ? at : new Date();
  const minutes = minutesUntil(opensAt, now);
  if (minutes == null) return false;
  const windowMinutes = PREP_PAUSE_MS / 60_000;
  return minutes <= windowMinutes && minutes >= -windowMinutes;
}
