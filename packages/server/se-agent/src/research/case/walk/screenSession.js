import { symbolIsOpen } from "../symbols.js";
import { openMarketSweep, openMarketTriageCounts } from "./sessionOrder.js";
import { screenWalkSymbols } from "./screenWalk.js";

const NO_OPEN_DEEP_DIVE =
  "No market on this list is open. Deep-dive the next closed name so the case is ready when that market opens. A buy waits.";

/** Every session sentence this module (and earlier versions) wrote into a screen summary. */
const SCREEN_SESSION_CLAUSE =
  /Quick pass over open markets: .*?\.(?: Buy-bar on open markets: .*?\.)? Research .+ first\.|No market on this list is open\. Research .+ first so the case is ready when that market opens\. A buy waits\.|No market on this list is open\. Deep-dive the next closed name so the case is ready when that market opens\. A buy waits\.|Open for a buy: .*?\. Research the first open name\. Rank is kept inside the open names, then inside the closed names\.|Open for a buy: .*?\. Research stays in the listed order\.|No market on this list is open\. A buy waits\. Research stays in the listed order\.|Open now: .*?\. Research the first open unread name\.|No known-open session on this screen\. This pass is research only\.|Research the first unread name\.|Research the first open unread name\./g;

function hasAnyTriage(screen) {
  return (
    Array.isArray(screen.readySymbols) ||
    Array.isArray(screen.unreadableSymbols) ||
    Array.isArray(screen.storeRejects)
  );
}

function openMarketsLine(screenOrSymbols, openBatch, now) {
  const markets = openMarketSweep(openBatch, now)
    .map((group) => `${group.exchange} ${group.count}`)
    .join(", ");
  const screen = Array.isArray(screenOrSymbols)
    ? { symbols: screenOrSymbols }
    : screenOrSymbols || {};
  const triage = openMarketTriageCounts(screen, openBatch, now);
  const triageLine = hasAnyTriage(screen)
    ? ` Buy-bar on open markets: ${triage.ready} ready, ${triage.out} out, ${triage.missingKept} missing kept.`
    : "";
  return `Quick pass over open markets: ${markets}.${triageLine} Research ${openBatch[0]} first.`;
}

export function screenSessionLine(
  screenOrSymbols,
  now = new Date(),
  earningsBySymbol = null,
  options = {}
) {
  const walk = screenWalkSymbols(screenOrSymbols, now, earningsBySymbol, options);
  const openBatch = walk.filter((symbol) => symbolIsOpen(symbol, now));
  if (openBatch.length) return openMarketsLine(screenOrSymbols, openBatch, now);
  if (walk.length) {
    return `No market on this list is open. Research ${walk[0]} first so the case is ready when that market opens. A buy waits.`;
  }
  return NO_OPEN_DEEP_DIVE;
}

/**
 * Rebuild the session sentence from the stored screen and the clock now.
 * Percentile order in the summary stays as saved.
 *
 * @param {string} summary
 * @param {object|string[]} screenOrSymbols
 * @param {Date} [now]
 */
export function refreshScreenSummary(
  summary,
  screenOrSymbols,
  now = new Date(),
  earningsBySymbol = null,
  options = {}
) {
  const line = screenSessionLine(screenOrSymbols, now, earningsBySymbol, options);
  const stripped = String(summary || "")
    .replace(SCREEN_SESSION_CLAUSE, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+\./g, ".")
    .trim();
  if (!stripped) return line;
  return `${stripped} ${line}`;
}
