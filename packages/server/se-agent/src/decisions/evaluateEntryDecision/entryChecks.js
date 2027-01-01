// The five entry checks (book, filing, liquidity, concentration, thesis) and their merged reasons.
import { evaluateBookCheck, positionIdentity } from "../bookCheck.js";
import { hasShareIdentity } from "../buyDecisionInputs.js";
import { evaluateConcentration } from "../concentration.js";
import { evaluateFilingWindow } from "../filingWindow.js";
import { evaluateLiquidity } from "../liquidity.js";
import { pickCompanyFromDeepDive, resolvePositionValueUsd } from "../portfolioManager.js";
import { evaluateThesisDelta } from "../thesisDelta.js";
import { readCountry, readDcf, readIndustry, readName, readSector } from "./companyFacts.js";

const CHECK_ORDER = Object.freeze(["book", "filing", "liquidity", "concentration", "thesis"]);

/** Every broker position with its deep-dive sector, country, industry, and name. */
function concentrationHoldings(positions, companies) {
  return (Array.isArray(positions) ? positions : []).map((pos) => {
    const id = positionIdentity(pos);
    const detail = id.mapped ? pickCompanyFromDeepDive({ companies }, id.symbol) : null;
    return {
      mapped: id.mapped,
      symbol: id.symbol,
      ticker: id.ticker,
      sector: readSector(detail),
      country: readCountry(detail),
      industry: readIndustry(detail),
      name: readName(detail),
      marketValue: resolvePositionValueUsd(pos),
    };
  });
}

/**
 * @param {{
 *   candidateSymbol: string, candidate: object|null, inputs: object, companies: object[],
 *   issuerListings: string[], listingRole: object|null, disclosures: object, thesis: object|null,
 *   positions: object[], openOrders: object[], notionalUsd: number|null, equityUsd: number,
 *   topUp?: boolean, limits: object, now: Date,
 * }} facts
 */
export function runEntryChecks(facts) {
  const { candidate, inputs, limits, notionalUsd } = facts;
  return {
    book: evaluateBookCheck({
      candidateSymbol: facts.candidateSymbol,
      topUp: facts.topUp,
      candidateIsin: inputs.isin,
      identityKnown: hasShareIdentity(inputs),
      issuerListings: facts.issuerListings,
      listingRole: facts.listingRole,
      positions: facts.positions,
      openOrders: facts.openOrders,
    }),
    filing: evaluateFilingWindow({
      items: facts.disclosures?.items,
      loadError: facts.disclosures?.error || null,
      now: facts.now,
      filingEventDays: limits.filingEventDays,
      filingUnreachableDays: limits.filingUnreachableDays,
    }),
    liquidity: evaluateLiquidity({
      notionalUsd,
      averageDailyDollarVolume20Usd: inputs.averageDailyDollarVolume20Usd,
      maxAdvPct: limits.maxAdvPct,
    }),
    concentration: evaluateConcentration({
      candidateSymbol: facts.candidateSymbol,
      topUp: facts.topUp,
      notionalUsd,
      accountEquityUsd: facts.equityUsd,
      candidateSector: readSector(candidate),
      candidateCountry: readCountry(candidate),
      candidateIndustry: readIndustry(candidate),
      candidateName: readName(candidate),
      holdings: concentrationHoldings(facts.positions, facts.companies),
      maxSectorWeightPct: limits.maxSectorWeightPct,
      maxSectorHoldings: limits.maxSectorHoldings,
      maxCountryWeightPct: limits.maxCountryWeightPct,
    }),
    thesis: evaluateThesisDelta({ thesis: facts.thesis, currentDcf: readDcf(candidate) }),
  };
}

/** Reasons of every check, in check order. */
export function checkReasons(checks) {
  return CHECK_ORDER.flatMap((key) => [...checks[key].reasons]);
}
