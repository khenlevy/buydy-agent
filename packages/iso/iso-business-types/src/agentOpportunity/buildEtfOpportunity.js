/** Assemble one pre-scored ETF opportunity document. */
import { finiteOrNull } from '@buydy/iso-js';
import { openingWaveForExchange } from '@buydy/iso-opening-hours';
import { observedVerdict, passFailVerdict } from './buyBarRules.js';
import { plainDossierLine } from './dossierLine.js';

function etfFailedChecks(buyback, liquid) {
  if (!buyback) return ['etf_label'];
  if (!liquid) return ['etf_liquidity'];
  return [];
}

/**
 * One pre-scored ETF document. Eligible only for a liquid buyback fund.
 *
 * @param {{ symbol: string, exchange?: string, labelId?: string, buyback?: boolean, liquidEligible?: boolean, opportunityScore?: number|null, etfDuelVector?: Array<number|null>, asOf?: string }} input
 * @returns {import('../agentOpportunity.js').AgentOpportunityDoc}
 */
export function buildEtfOpportunity(input = {}) {
  const buyback = input.buyback === true;
  const liquid = input.liquidEligible === true;
  const score = finiteOrNull(input.opportunityScore);
  const asOf = input.asOf || '';

  return {
    symbol: input.symbol,
    assetType: 'ETF',
    exchange: input.exchange || '',
    sector: '',
    industry: '',
    labelId: buyback ? input.labelId || null : null,
    buyBarEligible: buyback && liquid,
    failedChecks: etfFailedChecks(buyback, liquid),
    pendingChecks: score == null ? ['EtfOpportunityScore'] : [],
    missingDuelPercentiles: [],
    timezoneWave: openingWaveForExchange(input.exchange),
    archetype: buyback ? 'BUYBACK_ETF_DISLOCATION' : null,
    rankScore: score,
    etfDuelVector: Array.isArray(input.etfDuelVector)
      ? input.etfDuelVector.map((value) => finiteOrNull(value))
      : null,
    dossierLines: [
      `asOf: ${asOf}`,
      plainDossierLine(
        'label',
        input.labelId || null,
        passFailVerdict(buyback),
      ),
      plainDossierLine('etfLiquidEligible', liquid, passFailVerdict(liquid)),
      plainDossierLine('EtfOpportunityScore', score, observedVerdict(score)),
    ],
    asOf,
    metricsAsOf: asOf,
  };
}
