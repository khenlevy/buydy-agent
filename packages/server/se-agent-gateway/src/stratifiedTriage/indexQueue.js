// Stratified queue from index docs: stocks round-robin by sector and archetype, plus a short buyback-ETF list.
import { roundRobin } from "./roundRobin.js";
import { sectorOf, symbolOf } from "./rowReaders.js";
import { sectorIsCapped } from "./sectorCap.js";
import {
  byRankThenSymbol,
  exchangeMatches,
  indexDocAdmitted,
  isEtfDoc,
  STOCK_ARCHETYPES,
} from "./indexDocRules.js";

const ETF_BOARD_SIZE = 5;

/** Admitted stock docs bucketed sector -> archetype -> docs; ETFs listed apart. */
function bucketDocs(docs, input, holdings) {
  /** @type {Map<string, Map<string, object[]>>} */
  const buckets = new Map();
  const etfs = [];
  for (const doc of docs) {
    if (!indexDocAdmitted(doc)) continue;
    if (input.exchange && !exchangeMatches(doc, input.exchange)) continue;
    if (isEtfDoc(doc)) {
      etfs.push(doc);
      continue;
    }
    if (!STOCK_ARCHETYPES.includes(doc?.archetype)) continue;
    const sector = sectorOf(doc);
    if (!sector || sectorIsCapped(holdings, sector, input.equityUsd)) continue;
    if (!buckets.has(sector)) buckets.set(sector, new Map());
    const bucket = buckets.get(sector);
    const list = bucket.get(doc.archetype) || [];
    list.push(doc);
    bucket.set(doc.archetype, list);
  }
  return { buckets, etfs };
}

function uniqueSymbols(docs, max = Infinity) {
  const symbols = [];
  const seen = new Set();
  for (const doc of docs) {
    const symbol = symbolOf(doc);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    symbols.push(symbol);
    if (symbols.length >= max) break;
  }
  return symbols;
}

/** Sector A-Z, archetypes in fixed order, each list by rank. */
function rankedStockLists(buckets) {
  const sectors = [...buckets.keys()].sort((a, b) => a.localeCompare(b));
  return sectors.flatMap((sector) =>
    STOCK_ARCHETYPES.map((archetype) => {
      const list = buckets.get(sector).get(archetype) || [];
      return list.sort(byRankThenSymbol);
    })
  );
}

/**
 * Round-robin stock names across sector and archetype. Buyback ETFs stay a
 * separate list of at most five, ordered by rank score.
 *
 * @param {{
 *   docs?: object[],
 *   exchange?: string,
 *   holdings?: Array<{ sector?: string|null, marketValueUsd?: number }>,
 *   equityUsd?: number|null,
 * }} input
 */
export function stratifiedIndexQueue(input = {}) {
  const docs = Array.isArray(input.docs) ? input.docs : [];
  const holdings = Array.isArray(input.holdings) ? input.holdings : [];
  const { buckets, etfs } = bucketDocs(docs, input, holdings);
  const symbols = uniqueSymbols(roundRobin(rankedStockLists(buckets)));
  etfs.sort(byRankThenSymbol);
  return { symbols, etfSymbols: uniqueSymbols(etfs, ETF_BOARD_SIZE) };
}
