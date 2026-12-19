import { classifyHeatmapCompany, hasKnownEntryMetadata } from "../../decisions/screenTriage.js";
import { exchangeRotation, symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { finiteReading } from "../../shared/numbers.js";
import { isOtcSymbolOrVenue } from "../../shared/otcListing.js";

const CLOSED_CLOSE_RANK = 10000;
const UNKNOWN_CLOSE_RANK = 9999;
const MAX_RANK_ORDER_ROWS = 8000;

function upperSymbol(company) {
  return String(company?.symbol || "").toUpperCase();
}

/** Pink-sheet / OTC venue, or a five-letter US ticker ending F or Y (foreign ordinary / ADR). */
export function isOtcListing(company) {
  const symbol = upperSymbol(company);
  const exchange = String(
    company?.exchange || company?.listingExchange || company?.Exchange || ""
  ).toUpperCase();
  return isOtcSymbolOrVenue(symbol, exchange);
}

function isLiveSession(session) {
  return Boolean(session.known && session.isOpen === true && session.exchange !== "BYBIT");
}

/**
 * 0 open+ready with entry metadata, 1 open+ready, 2 open+unreadable, 3 closed+ready, 4 the rest.
 */
function liveTier(company, now) {
  const open = isLiveSession(symbolExchangeSession(upperSymbol(company), now));
  const bucket = classifyHeatmapCompany(company)?.bucket;
  if (open && bucket === "ready") return hasKnownEntryMetadata(company) ? 0 : 1;
  if (open && bucket === "unreadable") return 2;
  if (!open && bucket === "ready") return 3;
  return 4;
}

function closeRank(company, now, closeOrder) {
  const session = symbolExchangeSession(upperSymbol(company), now);
  if (!session.known || session.isOpen !== true || !session.exchange) return CLOSED_CLOSE_RANK;
  return closeOrder.get(session.exchange) ?? UNKNOWN_CLOSE_RANK;
}

/**
 * Display order for the model: live tier first, then (open tiers only) the market closing soonest,
 * then the stored opportunity score. The stored rank order itself is not changed.
 */
export function orderCompaniesForLiveDisplay(companies, now = new Date()) {
  const rotation = exchangeRotation(now);
  const closeOrder = new Map(rotation.open.map((row, idx) => [row.exchange, idx]));
  return [...(companies || [])].sort((a, b) => {
    const tierA = liveTier(a, now);
    const t = tierA - liveTier(b, now);
    if (t !== 0) return t;
    if (tierA <= 2) {
      const c = closeRank(a, now, closeOrder) - closeRank(b, now, closeOrder);
      if (c !== 0) return c;
    }
    return (Number(b?.opportunityScore) || 0) - (Number(a?.opportunityScore) || 0);
  });
}

/** Stored rank order. An unscored name keeps a `null` standing; it is never read as 0. */
export function rankOrderRows(listed) {
  return listed
    .map((company) => ({
      symbol: upperSymbol(company),
      standing: finiteReading(company?.opportunityScore),
    }))
    .filter((row) => row.symbol)
    .slice(0, MAX_RANK_ORDER_ROWS);
}
