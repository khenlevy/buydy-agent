/** Assemble one pre-scored stock opportunity document. */
import { openingWaveForExchange } from '@buydy/iso-opening-hours';
import { stockReadings } from './stockReadings.js';
import { stockBuyBarChecks } from './stockBuyBarChecks.js';
import { pickStockArchetype } from './stockArchetype.js';
import { buildStockDossierLines } from './stockDossier.js';
import { duelLevel, missingDuelPercentiles } from './cohortPercentiles.js';
import { isSecondaryListing } from '../issuerListings.js';

/**
 * One pre-scored stock document. A null buy-bar number or an earnings-miss trap stays ineligible.
 * This builder has no filing read, so a trap is never treated as confirmed.
 *
 * A listing that duplicates another listing of the same company (`listingRole`, see
 * issuerListings.js) is stored with `isPrimaryListing: false` and the main symbol, so a
 * reader that buys can skip it. No role means one listing: primary.
 *
 * @param {{ symbol: string, exchange?: string, sector?: string, industry?: string, metrics?: object, sectorPct?: object, industryPct?: object, asOf?: string, listingRole?: object|null }} input
 * @returns {import('../agentOpportunity.js').AgentOpportunityDoc}
 */
export function buildStockOpportunity(input = {}) {
  const metrics = input.metrics || {};
  const readings = stockReadings(metrics, input.sectorPct, input.industryPct);
  const trap = metrics.EarningsMissTrap === true;
  const { failedChecks, pendingChecks, buyBarEligible } = stockBuyBarChecks(
    readings,
    trap,
  );
  const { archetype, rankScore } = pickStockArchetype(metrics, trap);
  const asOf = input.asOf || '';
  const secondary = isSecondaryListing(input.listingRole);
  const listings = Array.isArray(input.listingRole?.listings)
    ? input.listingRole.listings
    : [];

  return {
    symbol: input.symbol,
    assetType: 'STOCK',
    exchange: input.exchange || '',
    sector: input.sector || '',
    industry: input.industry || '',
    labelId: null,
    buyBarEligible,
    failedChecks,
    pendingChecks,
    missingDuelPercentiles: missingDuelPercentiles(
      input.sectorPct,
      input.industryPct,
    ),
    timezoneWave: openingWaveForExchange(input.exchange),
    archetype,
    rankScore,
    dossierLines: buildStockDossierLines(metrics, readings, asOf),
    etfDuelVector: null,
    duelPercentiles: {
      sector: duelLevel(input.sectorPct),
      industry: duelLevel(input.industryPct),
    },
    asOf,
    metricsAsOf: asOf,
    isPrimaryListing: !secondary,
    primarySymbol: secondary ? input.listingRole.primarySymbol : input.symbol,
    issuerListings: listings.length > 1 ? listings : [],
  };
}
