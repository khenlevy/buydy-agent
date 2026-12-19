// Rank exchanges by today's close: soonest close first, open-but-unlisted next, none or crypto last.
import { marketsBySoonestClose } from "./marketTime.js";

/** Close-rank for an exchange missing from today's close list. */
export const UNRANKED_EXCHANGE = 10000;
/** Close-rank for no exchange or the always-open crypto venue: always last. */
export const LAST_EXCHANGE = 10001;

/**
 * Builds the close list once and returns a ranker for upper-case exchange codes.
 *
 * @param {Date} now
 * @returns {(exchange: string) => number}
 */
export function exchangeCloseRanker(now) {
  const closeRank = new Map(marketsBySoonestClose(now).map((row, index) => [row.exchange, index]));
  return (exchange) => {
    if (!exchange || exchange === "BYBIT") return LAST_EXCHANGE;
    return closeRank.get(exchange) ?? UNRANKED_EXCHANGE;
  };
}
