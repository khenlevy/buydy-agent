/**
 * Stock peer percentile math — dense rank + IQR capping + metric filters.
 * No MongoDB. Rules from ./percentileRules.js. Public entry; logic lives in ./peerPercentileMath/.
 *
 * - percentileRank.js: dense-rank percentile of one value in a sorted array
 * - peerValues.js: which peer values enter a metric's pool (eligibility, magnitude limits)
 * - computePercentiles.js: sample gates, IQR capping, ranking of `{ symbol, value }` lists
 * - assignPercentiles.js: one metric across `{ symbol, metrics }` items
 * - computePercentilesForGroup.js: every metric in one peer group
 * - peDebug.js: opt-in P/E tracing (`DEBUG_PE_MISSING=true`)
 *
 * Mid-rank percentiles (ETF labels, heatmap views): ./midRankPercentile.js
 */
export { calculatePercentileRank } from './peerPercentileMath/percentileRank.js';
export { isEligibleForValuationPercentile } from './peerPercentileMath/peerValues.js';
export { computePercentiles } from './peerPercentileMath/computePercentiles.js';
export { assignPercentiles } from './peerPercentileMath/assignPercentiles.js';
export { computePercentilesForGroup } from './peerPercentileMath/computePercentilesForGroup.js';
