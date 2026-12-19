import { openingSequenceRank } from "@buydy/iso-opening-hours";
import { marketClock } from "../../../sessions/marketTime.js";
import { soonerMinutes } from "./sessionOrder.js";

export const STAGING_LEAD_MINUTES = 120;
const STAGED_STOCKS_PER_MARKET = 3;
const STAGED_ETFS_PER_MARKET = 2;
const STAGED_STOCKS_PER_WAVE = 2;
const STAGED_ETFS_PER_WAVE = 1;

/** Exchange of an index doc: its own field, else the symbol suffix. */
export function docExchange(doc) {
  const direct = String(doc?.exchange || "").toUpperCase();
  if (direct) return direct;
  const symbol = String(doc?.symbol || "").toUpperCase();
  const dot = symbol.lastIndexOf(".");
  return dot >= 0 ? symbol.slice(dot + 1) : "";
}

function isStagedEtf(doc) {
  return doc.assetType === "ETF" || doc.archetype === "BUYBACK_ETF_DISLOCATION";
}

/** Buy-bar eligible docs grouped by exchange, with that exchange's opening rank. */
function exchangeGroups(docs, now) {
  /** @type {Map<string, { exchange: string, rank: number, minutes: number|null, stocks: object[], etfs: object[] }>} */
  const groups = new Map();
  for (const doc of docs || []) {
    if (doc?.buyBarEligible !== true) continue;
    const exchange = docExchange(doc);
    const rank = openingSequenceRank(exchange);
    if (rank == null) continue;
    const symbol = String(doc?.symbol || "").toUpperCase();
    if (!symbol) continue;
    const minutes = marketClock(symbol, now).minutesToOpen;
    const group = groups.get(exchange) || {
      exchange,
      rank,
      minutes,
      stocks: [],
      etfs: [],
    };
    group.minutes = soonerMinutes(group.minutes, minutes);
    (isStagedEtf(doc) ? group.etfs : group.stocks).push(doc);
    groups.set(exchange, group);
  }
  return groups;
}

/** Exchange groups merged into opening-rank waves, lowest rank first. */
function openingWaves(groups) {
  const waves = new Map();
  for (const group of groups.values()) {
    const wave = waves.get(group.rank) || {
      rank: group.rank,
      minutes: group.minutes,
      groups: [],
    };
    wave.minutes = soonerMinutes(wave.minutes, group.minutes);
    wave.groups.push(group);
    waves.set(group.rank, wave);
  }
  return [...waves.values()].sort((a, b) => a.rank - b.rank);
}

const byRankScore = (a, b) => (Number(b.rankScore) || 0) - (Number(a.rankScore) || 0);

/**
 * Up to `limit` docs, best rank first. One per exchange first, then any exchange,
 * never past `cap` per exchange across all waves (`counts` carries across waves).
 */
function takeDiverse(docs, limit, counts, cap) {
  const sorted = [...docs].sort(byRankScore);
  const picked = [];
  const usedExchange = new Set();
  const accept = (doc, diverse) => {
    const { exchange } = doc;
    if (diverse && usedExchange.has(exchange)) return;
    if ((counts.get(exchange) || 0) >= cap) return;
    usedExchange.add(exchange);
    counts.set(exchange, (counts.get(exchange) || 0) + 1);
    picked.push(doc);
  };
  for (const doc of sorted) {
    if (picked.length >= limit) break;
    accept(doc, true);
  }
  for (const doc of sorted) {
    if (picked.length >= limit) break;
    if (!picked.includes(doc)) accept(doc, false);
  }
  return picked;
}

function waveDocs(wave, kind) {
  return wave.groups.flatMap((group) =>
    group[kind].map((doc) => ({ ...doc, exchange: group.exchange }))
  );
}

/**
 * While every stock exchange is closed, stage every upcoming opening rank.
 * Australia, Japan, Korea, Europe, then the Americas. Each rank contributes
 * 2 stocks and 1 buyback ETF. One exchange does not take a whole wave when
 * another exchange in that rank has a name, and no exchange exceeds 3 stocks
 * or 2 buyback ETFs.
 *
 * @param {object[]} docs
 * @param {Date} [now]
 */
export function stagedClosedIndexSymbols(docs, now = new Date()) {
  const waves = openingWaves(exchangeGroups(docs, now));
  const stockCount = new Map();
  const etfCount = new Map();
  const symbols = [];
  for (const wave of waves) {
    const stocks = takeDiverse(
      waveDocs(wave, "stocks"),
      STAGED_STOCKS_PER_WAVE,
      stockCount,
      STAGED_STOCKS_PER_MARKET
    );
    const etfs = takeDiverse(
      waveDocs(wave, "etfs"),
      STAGED_ETFS_PER_WAVE,
      etfCount,
      STAGED_ETFS_PER_MARKET
    );
    for (const doc of [...stocks, ...etfs]) symbols.push(String(doc.symbol).toUpperCase());
  }
  return symbols;
}
