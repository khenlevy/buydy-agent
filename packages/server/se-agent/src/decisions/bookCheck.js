import { isSecondaryListing } from "@buydy/iso-business-types";
import { checkResult } from "./entryDefaults.js";

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

/**
 * Map a broker position or open order to a Buydy symbol when the field is already TICKER.EXCHANGE.
 *
 * @param {object} row
 */
export function positionIdentity(row = {}) {
  const buydy = upper(row.buydySymbol);
  if (buydy.includes(".")) {
    return { mapped: true, symbol: buydy, ticker: buydy.split(".")[0] };
  }
  const raw = upper(row.symbol || row.ticker);
  if (raw.includes(".")) {
    return { mapped: true, symbol: raw, ticker: raw.split(".")[0] };
  }
  if (raw) return { mapped: false, symbol: null, ticker: raw };
  return { mapped: false, symbol: null, ticker: null };
}

function sameName(identity, candidateSymbol, candidateTicker) {
  if (identity.symbol && identity.symbol === candidateSymbol) return true;
  if (identity.ticker && identity.ticker === candidateTicker) return true;
  return false;
}

/**
 * @param {{
 *   candidateSymbol: string,
 *   topUp?: boolean, the order fills up this holding
 *   candidateIsin?: string|null,
 *   issuerListings?: string[],
 *   listingRole?: object|null,
 *   positions?: object[],
 *   openOrders?: object[],
 * }} input
 */
export function evaluateBookCheck(input = {}) {
  const candidateSymbol = upper(input.candidateSymbol);
  const candidateTicker = candidateSymbol.includes(".")
    ? candidateSymbol.split(".")[0]
    : candidateSymbol;
  const candidateIsin = input.candidateIsin ? String(input.candidateIsin).trim() : "";
  const issuerListings = new Set(
    (Array.isArray(input.issuerListings) ? input.issuerListings : [])
      .map((s) => upper(s))
      .filter((s) => s && s !== candidateSymbol)
  );
  const positions = Array.isArray(input.positions) ? input.positions : [];
  const openOrders = Array.isArray(input.openOrders) ? input.openOrders : [];
  const reasons = [];

  if (!candidateIsin && input.identityKnown !== true) {
    reasons.push("isin_unresolved");
  }

  // A duplicate listing of a multi-listed company (Frankfurt, Stuttgart, LSE `0xxx` lines):
  // only the company's main listing is bought. The role is stored by the scanner each cycle.
  const listingRole = input.listingRole || null;
  const secondary = isSecondaryListing(listingRole);
  if (secondary) reasons.push("secondary_listing");

  for (const pos of positions) {
    const id = positionIdentity(pos);
    if (sameName(id, candidateSymbol, candidateTicker)) {
      if (input.topUp !== true) reasons.push("already_held");
      const pnl = Number(pos.unrealizedPnl);
      if (Number.isFinite(pnl) && pnl < 0) reasons.push("adding_to_loser");
    } else if (id.symbol && issuerListings.has(id.symbol)) {
      reasons.push("same_issuer_other_listing");
    }
  }

  for (const order of openOrders) {
    const id = positionIdentity(order);
    if (
      sameName(id, candidateSymbol, candidateTicker) ||
      (id.symbol && issuerListings.has(id.symbol))
    ) {
      reasons.push("working_order_exists");
      break;
    }
  }

  return checkResult([...new Set(reasons)], {
    candidateSymbol,
    candidateIsin: candidateIsin || null,
    issuerListings: [...issuerListings],
    primarySymbol: secondary ? upper(listingRole.primarySymbol) : candidateSymbol,
    listingBasis: listingRole?.basis || null,
  });
}
