/**
 * Pre-scored agent opportunity documents (stocks and ETFs) for the local trading agent.
 * Public entry point; each builder and rule lives in ./agentOpportunity/.
 */

/**
 * @typedef {object} AgentOpportunityDoc
 * @property {string} symbol
 * @property {'STOCK'|'ETF'} assetType
 * @property {string} exchange
 * @property {string} sector
 * @property {string} industry
 * @property {string|null} [labelId]
 * @property {boolean} buyBarEligible
 * @property {string[]} failedChecks
 * @property {string[]} pendingChecks
 * @property {string[]} missingDuelPercentiles
 * @property {string|null} timezoneWave
 * @property {string|null} archetype
 * @property {number|null} rankScore
 * @property {string[]} dossierLines
 * @property {Array<number|null>|null} [etfDuelVector]
 * @property {string} asOf
 * @property {string} metricsAsOf
 * @property {boolean} [isPrimaryListing] false when this listing duplicates the company's main listing
 * @property {string} [primarySymbol] the company's main listing (this symbol when primary)
 * @property {string[]} [issuerListings] every listing of the company, main first; [] when listed once
 */

export { AGENT_MIN_DCF_UPSIDE } from './agentOpportunity/buyBarRules.js';
export { buildStockOpportunity } from './agentOpportunity/buildStockOpportunity.js';
export { buildEtfOpportunity } from './agentOpportunity/buildEtfOpportunity.js';
export { foldEtfLabelRows } from './agentOpportunity/foldEtfLabelRows.js';
