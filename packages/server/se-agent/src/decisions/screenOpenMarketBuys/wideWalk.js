// Continuous-walk screen: page the heatmap, keep open-exchange names in the wide net, cap rows per exchange.
import logger from "@buydy/se-logger";
import { isSecondaryListing } from "@buydy/iso-business-types";
import { clearsBuyQualityBar } from "../buyQualityBar.js";
import { WALK_SCREEN_BAR_METRICS } from "../screenTriage.js";
import { upperSymbolSet } from "../../research/case/symbols.js";
import { openBatchCap } from "../../research/openExchangeBatch.js";
import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { AGENT_BREADTH_METRICS, attachAgentScreenRanks } from "../../shapers/agentScreenRank.js";
import { upperText } from "../../shared/text.js";
import { exchangeKey } from "./exchangeKey.js";
import { opportunityRowFromHeatmapCompany } from "./opportunityRow.js";
import { optionNow, positiveIntOr } from "./options.js";
import { appendUniqueHeatmapCompanies } from "./heatmapBatchMerge.js";
import { isIbkrUnlistedLine } from "@buydy/se-agent-gateway";
import { isOtcListing, passesWideContinuous } from "./screenFilters.js";

// 10 x 4,000 rows covers the ~30.5k universe now that stocks-api serves an offset page in ~5 s
// (clamp + index, 2026-12-09). A walk the cap cuts short proposes nothing (screen_partial_pool).
const MAX_PAGES = 10;
const PAGE_LIMIT = 4000;

/**
 * Up to `maxPages` (default {@link MAX_PAGES}) heatmap pages, first copy of each symbol,
 * stopping when a page adds nothing. `partial` is true when the page cap cut the walk short.
 */
async function fetchHeatmapUniverse(provider, metrics, maxPages = MAX_PAGES) {
  const merged = [];
  const seen = new Set();
  let offset = 0;
  let partial = false;
  for (let page = 0; page < maxPages; page += 1) {
    const batchResult = await provider.screenStocksHeatmap({
      metrics,
      limit: PAGE_LIMIT,
      offset,
      onlyComplete: false,
    });
    const batch = Array.isArray(batchResult?.companies) ? batchResult.companies : [];
    const added = appendUniqueHeatmapCompanies(batch, seen, merged);
    const hasMore = batchResult?.pagination?.hasMore === true;
    partial = hasMore && added > 0;
    if (!hasMore || added === 0) break;
    offset += batch.length;
  }
  return { merged, partial };
}

/** Wide-net companies on an open, non-crypto exchange, grouped by exchange in rank order. */
function groupOpenByExchange(ranked, now) {
  const groups = new Map();
  for (const company of ranked) {
    if (isIbkrUnlistedLine(company?.symbol)) continue;
    // A duplicate listing of a multi-listed company: only its main listing is bought.
    if (isSecondaryListing(company)) continue;
    if (!passesWideContinuous(company)) continue;
    const session = symbolExchangeSession(upperText(company?.symbol), now);
    if (!session.known || session.isOpen !== true || !session.exchange) continue;
    if (session.exchange === "BYBIT") continue;
    const key = exchangeKey(session.exchange);
    const list = groups.get(key) || [];
    list.push(company);
    groups.set(key, list);
  }
  return groups;
}

/** Rows that clear the buy bar first, then the rest, at most `cap`. */
function clearingFirst(companies, cap) {
  const clearing = [];
  const other = [];
  for (const company of companies) {
    const row = opportunityRowFromHeatmapCompany(company);
    if (!row) continue;
    (clearsBuyQualityBar(row) ? clearing : other).push(row);
  }
  return [...clearing, ...other].slice(0, cap);
}

/**
 * Fetch ranked heatmap companies for the continuous walk.
 * The net is {@link passesWideContinuous}: ready, unreadable, and a modest upside miss.
 * Only open exchanges are kept. The buy plan still requires the full bar.
 *
 * @param {object} provider
 * @param {{
 *   now?: Date,
 *   avoidSymbols?: Iterable<string>,
 *   perExchangeCap?: number,
 *   maxPages?: number,
 * }} [options]
 */
export async function fetchOpenMarketBuyRows(provider, options = {}) {
  if (!provider || typeof provider.screenStocksHeatmap !== "function") return [];
  const now = optionNow(options);
  const avoid = upperSymbolSet(options.avoidSymbols);
  const perExchangeCap = positiveIntOr(options.perExchangeCap, openBatchCap());

  const metrics = [...new Set([...WALK_SCREEN_BAR_METRICS, ...AGENT_BREADTH_METRICS])];
  const { merged, partial } = await fetchHeatmapUniverse(
    provider,
    metrics,
    positiveIntOr(options.maxPages, MAX_PAGES)
  );
  if (partial) {
    // The API pages by symbol, so a capped walk is an alphabetical slice, not the best names.
    logger.business("[agent] open-market walk skipped", {
      action: "openMarketWalkSkipped",
      reason: "screen_partial_pool",
      rowsRead: merged.length,
      maxPages: positiveIntOr(options.maxPages, MAX_PAGES),
    });
    return [];
  }
  const ranked = attachAgentScreenRanks(
    merged.filter((company) => !isOtcListing(company) && !avoid.has(upperText(company?.symbol))),
    metrics
  );
  const groups = groupOpenByExchange(ranked, now);
  return [...groups.values()].flatMap((companies) => clearingFirst(companies, perExchangeCap));
}
