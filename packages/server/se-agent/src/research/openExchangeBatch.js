import {
  exchangeLabel,
  exchangeRotation,
  symbolExchangeSession,
} from "../sessions/exchangeSessions.js";
import { classifyHeatmapCompany, hasKnownEntryMetadata } from "../decisions/screenTriage.js";

/** Fraction of each open exchange's ranked names. `10` and `0.1` both mean 10%. */
export function openBatchPercent() {
  const n = Number(process.env.AGENT_OPEN_BATCH_PERCENT);
  if (!Number.isFinite(n) || n <= 0) return 0.1;
  const fraction = n > 1 ? n / 100 : n;
  return Math.min(fraction, 1);
}

/** Hard stop so one large open market cannot fill the day. */
export function openBatchCap() {
  const n = Number(process.env.AGENT_OPEN_BATCH_CAP);
  if (!Number.isFinite(n) || n < 1) return 20;
  return Math.trunc(n);
}

/**
 * How many ranked names from one open exchange enter the walk.
 * At least one when the exchange has a name. Never more than the cap.
 */
export function openBatchSize(count, percent = openBatchPercent(), cap = openBatchCap()) {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, cap, Math.max(1, Math.ceil(n * percent)));
}

function upperSymbol(symbol) {
  return String(symbol || "")
    .trim()
    .toUpperCase();
}

function toExcludeSet(exclude) {
  const out = new Set();
  if (!exclude) return out;
  for (const raw of exclude) {
    const sym = upperSymbol(raw);
    if (sym) out.add(sym);
  }
  return out;
}

function groupOrderedOpenExchanges(symbols, now = new Date(), exclude = null) {
  const excluded = toExcludeSet(exclude);
  const groups = new Map();
  for (const raw of symbols || []) {
    const symbol = upperSymbol(raw);
    if (!symbol) continue;
    const session = symbolExchangeSession(symbol, now);
    if (!session.known || session.isOpen !== true || !session.exchange) continue;
    const key = exchangeLabel(session.exchange).exchange || session.exchange;
    const row = groups.get(key) || { exchange: key, totalCount: 0, seen: new Set(), symbols: [] };
    if (!row.seen.has(symbol)) {
      row.seen.add(symbol);
      row.totalCount += 1;
      if (!excluded.has(symbol)) row.symbols.push(symbol);
    }
    groups.set(key, row);
  }
  const rotation = exchangeRotation(now);
  const closeOrder = new Map(rotation.open.map((row, index) => [row.exchange, index]));
  return [...groups.values()].sort((left, right) => {
    const leftBybit = left.exchange === "BYBIT" ? 1 : 0;
    const rightBybit = right.exchange === "BYBIT" ? 1 : 0;
    if (leftBybit !== rightBybit) return leftBybit - rightBybit;
    const leftAt = closeOrder.has(left.exchange) ? closeOrder.get(left.exchange) : 10000;
    const rightAt = closeOrder.has(right.exchange) ? closeOrder.get(right.exchange) : 10000;
    return leftAt - rightAt || left.exchange.localeCompare(right.exchange);
  });
}

/**
 * Top slice of each open exchange, soonest close first.
 * Rank inside an exchange is the incoming order. Closed and unknown venues are omitted.
 *
 * @param {string[]} symbols
 * @param {Date} [now]
 * @param {{ percent?: number, cap?: number, exclude?: Iterable<string> }} [options]
 * @returns {string[]}
 */
export function openExchangeBatch(symbols, now = new Date(), options = {}) {
  const percent = options.percent ?? openBatchPercent();
  const cap = options.cap ?? openBatchCap();
  const ordered = groupOrderedOpenExchanges(symbols, now, options.exclude);
  const batch = [];
  for (const group of ordered) {
    if (!group.symbols.length) continue;
    const size = openBatchSize(group.totalCount, percent, cap);
    batch.push(...group.symbols.slice(0, size));
  }
  return batch;
}

/**
 * Multi-wave open-exchange rotation for buy-bar-clearing (`ready`) opportunities:
 * Wave 1 visits each open exchange's `openBatchSize` slice in soonest-close order so
 * no large venue starves a closing venue; subsequent waves visit any remaining `ready`
 * names across open exchanges (up to `cap` per venue) before falling back to unreadable rows.
 *
 * @param {string[]} symbols
 * @param {Date} [now]
 * @param {{ percent?: number, cap?: number, exclude?: Iterable<string> }} [options]
 * @returns {string[]}
 */
export function openExchangeWaves(symbols, now = new Date(), options = {}) {
  const percent = options.percent ?? openBatchPercent();
  const cap = options.cap ?? openBatchCap();
  const ordered = groupOrderedOpenExchanges(symbols, now, options.exclude).map((group) => ({
    ...group,
    capped: group.symbols.slice(0, cap),
    waveSize: Math.max(1, openBatchSize(group.totalCount, percent, cap)),
  }));
  const out = [];
  let wave = 0;
  let addedInWave = true;
  while (addedInWave) {
    addedInWave = false;
    for (const group of ordered) {
      const start = wave * group.waveSize;
      if (start >= group.capped.length) continue;
      const slice = group.capped.slice(start, start + group.waveSize);
      if (slice.length) {
        out.push(...slice);
        addedInWave = true;
      }
    }
    wave += 1;
  }
  return out;
}

function triageRank(company) {
  const bucket = classifyHeatmapCompany(company)?.bucket;
  if (bucket === "ready") return 0;
  if (bucket === "unreadable") return 1;
  return 2;
}

function compareOpenCandidates(left, right) {
  const tier = triageRank(left) - triageRank(right);
  if (tier !== 0) return tier;
  if (triageRank(left) === 0) {
    const execDiff = Number(hasKnownEntryMetadata(right)) - Number(hasKnownEntryMetadata(left));
    if (execDiff !== 0) return execDiff;
  }
  return (Number(right?.opportunityScore) || 0) - (Number(left?.opportunityScore) || 0);
}

/**
 * The built-in loser view can erase a whole open exchange or fill its slots with
 * unreadable rows while buy-bar-clearing (`ready`) companies exist in the pool.
 * Always supplement open-market `ready` companies up to `openBatchCap()` first so
 * live buyable opportunities are never crowded out by unreadable rows, then top up
 * to `openBatchSize` with unreadable rows only if the open exchange still has room.
 *
 * @param {object[]} rawCompanies
 * @param {object[]} keptCompanies
 * @param {Date} [now]
 */
export function supplementOpenMarkets(rawCompanies = [], keptCompanies = [], now = new Date()) {
  const kept = new Set(
    keptCompanies.map((company) => String(company?.symbol || "").toUpperCase()).filter(Boolean)
  );
  const groups = new Map();
  for (const company of rawCompanies) {
    const symbol = String(company?.symbol || "").toUpperCase();
    if (!symbol) continue;
    const session = symbolExchangeSession(symbol, now);
    if (!session.known || session.isOpen !== true || !session.exchange) continue;
    const key = exchangeLabel(session.exchange).exchange || session.exchange;
    const row = groups.get(key) || [];
    row.push(company);
    groups.set(key, row);
  }
  const rotation = exchangeRotation(now);
  const closeOrder = new Map(rotation.open.map((row, index) => [row.exchange, index]));
  const orderedEntries = [...groups.entries()].sort(([left], [right]) => {
    const la = closeOrder.has(left) ? closeOrder.get(left) : 10000;
    const ra = closeOrder.has(right) ? closeOrder.get(right) : 10000;
    return la - ra || left.localeCompare(right);
  });

  const cap = openBatchCap();
  const extra = [];
  for (const [, companies] of orderedEntries) {
    const alreadyReady = companies.filter((company) => {
      const symbol = String(company?.symbol || "").toUpperCase();
      return kept.has(symbol) && triageRank(company) === 0;
    }).length;
    const readyNeed = Math.max(0, cap - alreadyReady);
    let addedReady = 0;
    if (readyNeed > 0) {
      const readyRanked = companies
        .filter((company) => triageRank(company) === 0)
        .sort(compareOpenCandidates);
      for (const company of readyRanked) {
        const symbol = String(company?.symbol || "").toUpperCase();
        if (!symbol || kept.has(symbol)) continue;
        extra.push(company);
        kept.add(symbol);
        addedReady += 1;
        if (addedReady >= readyNeed) break;
      }
    }

    const alreadyEligible = companies.filter((company) => {
      const symbol = String(company?.symbol || "").toUpperCase();
      return kept.has(symbol) && triageRank(company) < 2;
    }).length;
    const unreadNeed = Math.max(0, openBatchSize(companies.length) - alreadyEligible);
    if (unreadNeed > 0) {
      const unreadRanked = companies
        .filter((company) => triageRank(company) === 1)
        .sort(compareOpenCandidates);
      let addedUnread = 0;
      for (const company of unreadRanked) {
        const symbol = String(company?.symbol || "").toUpperCase();
        if (!symbol || kept.has(symbol)) continue;
        extra.push(company);
        kept.add(symbol);
        addedUnread += 1;
        if (addedUnread >= unreadNeed) break;
      }
    }
  }
  return extra;
}
