import { getZonedLocalDateKey, lookupStockExchangeSession } from "@buydy/iso-opening-hours";

const ALERT_THRESHOLD = 3;

/** Warn once per venue-local trading day, counting across passes in this process. */
export function createLotRefusalAlert(warn) {
  const countsByVenue = new Map();
  return (result) => {
    if (result?.placed !== false || result.reason !== "lot_size_unknown") return;
    if (!result.session?.known || !result.session.isOpen) return;
    const venue = lookupStockExchangeSession(result.session.exchange);
    const at = new Date(result.evaluatedAt);
    if (!venue || !result.evaluatedAt || !Number.isFinite(at.getTime())) return;

    const exchange = venue.exchangeCode || result.session.exchange;
    const tradingDate = getZonedLocalDateKey(venue.timezone, at);
    const previous = countsByVenue.get(exchange);
    const count = previous?.tradingDate === tradingDate ? previous.count + 1 : 1;
    countsByVenue.set(exchange, { tradingDate, count });
    if (count === ALERT_THRESHOLD) {
      warn("Repeated buy refusals: broker lot size could not be determined", {
        action: "buyLotRefusalsClustered",
        reason: "lot_size_unknown_cluster",
        exchange,
        tradingDate,
        count,
        symbol: result.symbol,
      });
    }
  };
}
