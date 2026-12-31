// Side loaders for the entry checks. Each one fails soft to its documented empty value.
import { LOCAL_OWNER_USER_ID } from "../../context/agentExecutionContext.js";
import { listJournalEntries } from "../../journal/agentTraderJournal.js";
import { getTraderMemory } from "../../journal/agentTraderMemory.js";
import { upperText } from "../../shared/text.js";

function listingSymbolsFromSearch(payload) {
  const suggestions = payload?.suggestions || payload?.data?.suggestions || [];
  return (Array.isArray(suggestions) ? suggestions : [])
    .map((row) => upperText(row.symbol || row.Code || row.code))
    .filter((s) => s.includes("."));
}

/** Exchange-suffixed listings of the same issuer, found by ISIN search. [] when unknown. */
export async function loadIssuerListings(provider, isin) {
  if (!isin || typeof provider.searchStocksAndUniverse !== "function") return [];
  try {
    return listingSymbolsFromSearch(await provider.searchStocksAndUniverse({ query: isin }));
  } catch {
    return [];
  }
}

/** The scanner's stored main-listing role of the deep-dived candidate, or null. */
export function candidateListingRole(candidate) {
  const role = candidate?.listingRole || candidate?.metrics?.listingRole || null;
  return role && typeof role === "object" ? role : null;
}

/**
 * ISIN-search listings plus every listing on the stored role (it also knows ADRs and lines
 * without an ISIN), so a holding on any listing of the company counts as the same company.
 */
export function mergeIssuerListings(searchListings, listingRole) {
  const fromRole = Array.isArray(listingRole?.listings) ? listingRole.listings : [];
  return [
    ...new Set(
      [...(searchListings || []), ...fromRole.map(upperText)].filter((s) => s.includes("."))
    ),
  ];
}

/**
 * Holdings that are the candidate's company under another listing, by the company IDs that every
 * listing shares (LEI, CIK). Finds them without an ISIN.
 *
 * @param {object|null} candidate deep-dive company
 * @param {object[]} companies deep-dive companies of the book
 */
export function sameCompanyListings(candidate, companies) {
  const { lei, cik } = candidate?.corporate || {};
  if (!lei && !cik) return [];
  return (Array.isArray(companies) ? companies : [])
    .filter((row) => {
      const ids = row?.corporate || {};
      return (lei && ids.lei === lei) || (cik && ids.cik === cik);
    })
    .map((row) => upperText(row.symbol || row.company?.symbol))
    .filter((symbol) => symbol.includes("."));
}

/** Last ten filings; a load failure is kept as `error` so the filing check can block on it. */
export async function loadDisclosures(provider, symbol) {
  if (typeof provider.getCompanyDisclosures !== "function") return { items: [], error: null };
  try {
    return await provider.getCompanyDisclosures({ symbol, limit: 10 });
  } catch (err) {
    return { items: [], error: err?.message || String(err) };
  }
}

/** The caller's thesis when given, else the newest open thesis journal row, else null. */
export async function loadOpenThesis(input, symbol) {
  if (input.thesis !== undefined) return input.thesis;
  try {
    const rows = await listJournalEntries({
      userId: input.userId || LOCAL_OWNER_USER_ID,
      kinds: ["thesis"],
      symbol,
      limit: 5,
    });
    return rows.find((row) => row.payload?.status === "open") || null;
  } catch {
    return null;
  }
}

/** Policy and avoid list: caller values win, trader memory fills the gaps. */
export async function loadPolicyMemory(input) {
  let policy = input.policy;
  let avoidSymbols = input.avoidSymbols;
  if (policy !== undefined && avoidSymbols !== undefined) return { policy, avoidSymbols };
  try {
    const memory = await getTraderMemory({ userId: input.userId || LOCAL_OWNER_USER_ID });
    if (policy === undefined) policy = memory.policy;
    if (avoidSymbols === undefined) avoidSymbols = memory.avoidSymbols;
  } catch {
    policy = policy || null;
    avoidSymbols = avoidSymbols || [];
  }
  return { policy, avoidSymbols };
}
