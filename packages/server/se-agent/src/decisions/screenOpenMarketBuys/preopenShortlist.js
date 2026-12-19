// Preopen shortlist: the strict top names per market about to open, and their grouping by exchange.
import { inferCountryIsoFromListing, isSecondaryListing } from "@buydy/iso-business-types";
import { WALK_SCREEN_BAR_METRICS } from "../screenTriage.js";
import { upperSymbolSet } from "../../research/case/symbols.js";
import { attachAgentScreenRanks } from "../../shapers/agentScreenRank.js";
import { upperText } from "../../shared/text.js";
import { companyExchange, exchangeKey } from "./exchangeKey.js";
import { opportunityRowFromHeatmapCompany } from "./opportunityRow.js";
import { optionNow, positiveIntOr } from "./options.js";
import { marketsOpeningWithin } from "./preopenWindow.js";
import { appendUniqueHeatmapCompanies } from "./heatmapBatchMerge.js";
import { isOtcListing, passesPreopenShortlist } from "./screenFilters.js";

export const PREOPEN_SHORTLIST_SIZE = 5;
const PREOPEN_PAGE_LIMIT = 4000;
const PREOPEN_MAX_PAGES = 3;

/** Full country-scoped heatmap pool; a failed call yields null so the market is skipped. */
async function screenCountry(provider, metrics, country) {
  const companies = [];
  const seen = new Set();
  let offset = 0;
  for (let page = 0; page < PREOPEN_MAX_PAGES; page += 1) {
    let batchResult = null;
    try {
      batchResult = await provider.screenStocksHeatmap({
        metrics,
        countryIsos: [country],
        limit: PREOPEN_PAGE_LIMIT,
        offset,
        onlyComplete: false,
      });
    } catch {
      return page === 0 ? null : { companies };
    }
    const batch = Array.isArray(batchResult?.companies) ? batchResult.companies : [];
    const added = appendUniqueHeatmapCompanies(batch, seen, companies);
    if (batchResult?.pagination?.hasMore !== true || added === 0) break;
    offset += batch.length;
  }
  return { companies };
}

/** Companies listed on `exchange`, not avoided, not OTC, not a duplicate of a main listing. */
function companiesOnExchange(batch, exchange, avoid, now) {
  return batch.filter((company) => {
    const symbol = upperText(company?.symbol);
    return (
      symbol &&
      !avoid.has(symbol) &&
      !isOtcListing(company) &&
      !isSecondaryListing(company) &&
      companyExchange(symbol, now) === exchange
    );
  });
}

/** Ranked companies that pass the strict preset, highest opportunity score first, top few. */
function strictTop(companies, metrics, shortlistSize = PREOPEN_SHORTLIST_SIZE) {
  const strict = attachAgentScreenRanks(companies, metrics).filter((company) =>
    passesPreopenShortlist(company)
  );
  strict.sort((a, b) => (Number(b?.opportunityScore) || 0) - (Number(a?.opportunityScore) || 0));
  return strict.slice(0, shortlistSize);
}

function presetRows(companies, exchange, market) {
  const rows = [];
  for (const company of companies) {
    const row = opportunityRowFromHeatmapCompany(company);
    if (!row) continue;
    rows.push({
      ...row,
      preset: true,
      exchange,
      opensAt: market.opensAt instanceof Date ? market.opensAt.toISOString() : null,
    });
  }
  return rows;
}

/**
 * One Buydy heatmap call per upcoming market. Keeps the strict top
 * {@link PREOPEN_SHORTLIST_SIZE} names. Does not walk the full universe.
 *
 * @param {object} provider
 * @param {{ now?: Date, avoidSymbols?: Iterable<string>, markets?: Array<{ exchange: string, opensAt?: Date }>, shortlistSize?: number }} [options]
 */
export async function fetchPreopenShortlist(provider, options = {}) {
  if (!provider || typeof provider.screenStocksHeatmap !== "function") return [];
  const now = optionNow(options);
  const avoid = upperSymbolSet(options.avoidSymbols);
  const markets = Array.isArray(options.markets) ? options.markets : marketsOpeningWithin(now);
  const shortlistSize = positiveIntOr(options.shortlistSize, PREOPEN_SHORTLIST_SIZE);
  const metrics = [...WALK_SCREEN_BAR_METRICS];
  const rows = [];
  for (const market of markets) {
    const exchange = exchangeKey(market?.exchange);
    if (!exchange || exchange === "BYBIT") continue;
    const country = inferCountryIsoFromListing(exchange);
    if (!country) continue;
    const batchResult = await screenCountry(provider, metrics, country);
    if (!batchResult) continue;
    const batch = Array.isArray(batchResult?.companies) ? batchResult.companies : [];
    const top = strictTop(companiesOnExchange(batch, exchange, avoid, now), metrics, shortlistSize);
    rows.push(...presetRows(top, exchange, market));
  }
  return rows;
}

/**
 * @param {Array<object>} rows
 * @param {Date} [now]
 */
export function groupPreopenShortlist(rows, now = new Date()) {
  const byExchange = new Map();
  for (const row of rows || []) {
    const exchange = exchangeKey(row?.exchange) || companyExchange(row?.symbol, now);
    if (!exchange) continue;
    const list = byExchange.get(exchange) || [];
    list.push(row);
    byExchange.set(exchange, list);
  }
  // Rows are stored whole, including decisionInputs written at prep. This file does not resolve them.
  return [...byExchange.entries()].map(([exchange, list]) => ({
    exchange,
    opensAt: list.find((row) => row.opensAt)?.opensAt || null,
    symbols: list.map((row) => row.symbol),
    rows: list,
  }));
}
