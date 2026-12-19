/**
 * Buydy composite score (shadow only: no decision reads it yet).
 *
 * Five factor groups, each the mean of the polarity-adjusted peer ranks it can read. The input
 * ranks are the global percentile jobs' raw ranks (0-1, 1 = the highest raw value), never the
 * exchange-cohort overwrite, whose direction differs on MIXED_DIRECTION_RANK_IDS.
 *
 * - A metric with `higherIsBetter: false` scores `1 - rank`.
 * - A group is null when fewer than half of its metrics have a rank.
 * - The composite (0-100) is the mean of the groups, null when two or more groups are null.
 * - Banks, lenders and insurers (isDcfExcludedFinancial) score on their own set and are null
 *   without a value reading: price-to-book is not a stored metric yet, so they are null today.
 *
 * Directions follow the catalog's lower-is-better categories and the agent's overrides
 * (evaluateGoal.js metricPolarityById), with three ids the catalog files under a
 * higher-is-better category but that are lower-is-better here: EvToEbitdaCurrent (a cheaper
 * multiple), and in the price group PriceChange6M, PriceChange1Y and DistFrom52wHigh, which score
 * a dislocation (the exchange-cohort catalog ranks them the same way).
 */

/** An industry smaller than this scores on its sector rank instead. */
export const COMPOSITE_MIN_INDUSTRY_PEERS = 10;

/** Where a group reads its ranks. `industry` falls back to `sector` for a small industry. */
export const COMPOSITE_RANK_LEVEL = Object.freeze({
  INDUSTRY: 'industry',
  SECTOR: 'sector',
  UNIVERSE: 'universe',
});

const up = (id, path = id) => Object.freeze({ id, path, higherIsBetter: true });
const down = (id, path = id) =>
  Object.freeze({ id, path, higherIsBetter: false });

export const COMPOSITE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'value',
    level: COMPOSITE_RANK_LEVEL.INDUSTRY,
    metrics: Object.freeze([
      down('EvToEbitdaCurrent'),
      down('PriceToEarningsCurrent'),
      up('FCFYieldCurrent'),
      up('ValuationLynch_Upside', 'valuationLynch.upsidePct'),
      up('ValuationDCF_Upside', 'valuationDCF.upsidePct'),
    ]),
  }),
  Object.freeze({
    id: 'quality',
    level: COMPOSITE_RANK_LEVEL.INDUSTRY,
    metrics: Object.freeze([
      up('ROECurrent'),
      up('CashROECurrent'),
      up('EBITMarginCurrent'),
      up('GrossMarginCurrent'),
      up('FCFMarginCurrent'),
      down('OpexToSalesCurrent'),
      down('AccrualGapToSalesCurrent'),
      down('RoeCashGapCurrent'),
    ]),
  }),
  Object.freeze({
    id: 'balanceSheet',
    level: COMPOSITE_RANK_LEVEL.SECTOR,
    metrics: Object.freeze([
      down('NetDebtToEBITDACurrent'),
      down('DebtToEquityCurrent'),
      up('InterestCoverageCurrent'),
      up('DebtSafetySpread'),
      down('NetDebtChange1Y'),
    ]),
  }),
  Object.freeze({
    id: 'trend',
    level: COMPOSITE_RANK_LEVEL.INDUSTRY,
    metrics: Object.freeze([
      up('EBITDAGrowth1Y'),
      up('EBITMarginChange1Y'),
      up('FCFMarginChange1Y'),
      down('PriceToEarningsChange3M'),
      up('DividendGrowth3Y'),
    ]),
  }),
  Object.freeze({
    id: 'priceDislocation',
    level: COMPOSITE_RANK_LEVEL.UNIVERSE,
    metrics: Object.freeze([
      down('DistanceFrom1YLow'),
      down('DistFrom52wHigh'),
      down('PriceChange6M'),
      down('PriceChange1Y'),
      up('PlungeDislocationScore'),
      up('LoserDislocationScore'),
    ]),
  }),
]);

/**
 * Banks, lenders and insurers. PriceToBookCurrent and CostToIncomeCurrent are not stored metrics
 * yet; until they are, the value group is null and so is the financial composite.
 */
export const FINANCIAL_COMPOSITE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'value',
    level: COMPOSITE_RANK_LEVEL.INDUSTRY,
    metrics: Object.freeze([down('PriceToBookCurrent')]),
  }),
  Object.freeze({
    id: 'quality',
    level: COMPOSITE_RANK_LEVEL.INDUSTRY,
    metrics: Object.freeze([up('ROECurrent'), down('CostToIncomeCurrent')]),
  }),
  Object.freeze({
    id: 'trend',
    level: COMPOSITE_RANK_LEVEL.INDUSTRY,
    metrics: Object.freeze([up('DividendGrowth3Y')]),
  }),
]);

/** Every rank path the composite can read, by level (the snapshot stores these). */
export function compositeRankPaths() {
  const byLevel = {
    industry: new Set(),
    sector: new Set(),
    universe: new Set(),
  };
  for (const group of [...COMPOSITE_GROUPS, ...FINANCIAL_COMPOSITE_GROUPS]) {
    for (const metric of group.metrics) {
      if (group.level === COMPOSITE_RANK_LEVEL.UNIVERSE) {
        byLevel.universe.add(metric.path);
      } else {
        byLevel.industry.add(metric.path);
        byLevel.sector.add(metric.path);
      }
    }
  }
  return {
    industry: [...byLevel.industry],
    sector: [...byLevel.sector],
    universe: [...byLevel.universe],
  };
}

function rankOf(ranks, level, path) {
  const value = ranks?.[level]?.[path];
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

function resolveLevel(level, industryPeers) {
  if (level !== COMPOSITE_RANK_LEVEL.INDUSTRY) return level;
  const peers = Number(industryPeers);
  return Number.isFinite(peers) && peers >= COMPOSITE_MIN_INDUSTRY_PEERS
    ? COMPOSITE_RANK_LEVEL.INDUSTRY
    : COMPOSITE_RANK_LEVEL.SECTOR;
}

function round(value, places) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * Score one group.
 * @returns {{ score: number|null, level: string, present: number, total: number }}
 */
export function scoreCompositeGroup(group, ranks, industryPeers) {
  const level = resolveLevel(group.level, industryPeers);
  let sum = 0;
  let present = 0;
  for (const metric of group.metrics) {
    const rank = rankOf(ranks, level, metric.path);
    if (rank == null) continue;
    sum += metric.higherIsBetter ? rank : 1 - rank;
    present += 1;
  }
  const total = group.metrics.length;
  const score = present * 2 < total ? null : round(sum / present, 4);
  return { score, level, present, total };
}

/**
 * @param {{
 *   ranks: { sector?: object, industry?: object, universe?: object },
 *   industryPeers?: number|null,
 *   financial?: boolean,
 * }} input global raw ranks by level, keyed by metric path
 * @returns {{
 *   score: number|null,
 *   set: 'general'|'financial',
 *   groups: Record<string, number|null>,
 *   detail: Record<string, { score: number|null, level: string, present: number, total: number }>,
 *   reason: string|null,
 * }}
 */
export function computeCompositeScore({
  ranks,
  industryPeers,
  financial = false,
}) {
  const set = financial ? 'financial' : 'general';
  const definition = financial ? FINANCIAL_COMPOSITE_GROUPS : COMPOSITE_GROUPS;
  const groups = {};
  const detail = {};
  for (const group of definition) {
    detail[group.id] = scoreCompositeGroup(group, ranks, industryPeers);
    groups[group.id] = detail[group.id].score;
  }
  const scores = Object.values(groups).filter((score) => score != null);
  const nullGroups = definition.length - scores.length;

  let reason = null;
  if (financial && groups.value == null) reason = 'financial_value_missing';
  else if (nullGroups >= 2) reason = 'too_few_groups';

  const score =
    reason || scores.length === 0
      ? null
      : round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100, 2);
  return { score, set, groups, detail, reason };
}
