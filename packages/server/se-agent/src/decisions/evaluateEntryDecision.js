// Entry decision for a BUY: preflight, load book and facts, run the five entry checks, then the buy gate.
import { policyEntryReasons } from "../policy/updateTraderPolicy.js";
import { positionIdentity } from "./bookCheck.js";
import { isSoldOut } from "./portfolio/positionReadings.js";
import { ENTRY_DEFAULTS } from "./entryDefaults.js";
import { resolveBuyDecisionInputs } from "./buyDecisionInputs.js";
import {
  loadBrokerPortfolioSnapshot,
  loadCompaniesFromDeepDive,
  pickCompanyFromDeepDive,
} from "./portfolioManager.js";
import { CONTRACT_NO_MATCH, activeContractCooldown } from "./contractCooldown.js";
import { activeSaleCooldown } from "./postSaleCooldown.js";
import { activeVenueCooldown } from "./venueCooldown.js";
import { buyGate } from "./evaluateEntryDecision/buyGate.js";
import { checkReasons, runEntryChecks } from "./evaluateEntryDecision/entryChecks.js";
import {
  candidateListingRole,
  loadDisclosures,
  loadIssuerListings,
  mergeIssuerListings,
  sameCompanyListings,
  loadOpenThesis,
  loadPolicyMemory,
} from "./evaluateEntryDecision/entryLoaders.js";
import { entryEquityUsd, entryNotionalUsd } from "./evaluateEntryDecision/entrySizing.js";
import { entryPreflight } from "./evaluateEntryDecision/preflight.js";

export { buyGate } from "./evaluateEntryDecision/buyGate.js";
export {
  DEFAULT_CLOSE_GUARD_MINUTES,
  decideCloseGuard,
  resolveCloseGuardMinutes,
} from "./evaluateEntryDecision/closeGuard.js";

/** Deep-dive the candidate plus every mapped holding; a failed dive yields no companies. */
async function loadCandidate(provider, candidateSymbol, positions) {
  const holdingSymbols = (Array.isArray(positions) ? positions : [])
    .map((pos) => positionIdentity(pos))
    .filter((id) => id.mapped)
    .map((id) => id.symbol);
  const diveSymbols = [...new Set([candidateSymbol, ...holdingSymbols])];
  const companies = await loadCompaniesFromDeepDive(provider, diveSymbols).catch(() => []);
  return { companies, candidate: pickCompanyFromDeepDive({ companies }, candidateSymbol) };
}

/** Book, deep dive, issuer listings, filings, and thesis, loaded in this order. */
async function loadEntryFacts(input, candidateSymbol) {
  const snapshot = await loadBrokerPortfolioSnapshot(input.broker);
  const { account, openOrders } = snapshot;
  // A sold stock is not a holding: 600909.SHG, sold on 2026-12-31, still filled a sector place.
  const positions = snapshot.positions.filter((row) => !isSoldOut(row));
  const { companies, candidate } = await loadCandidate(input.provider, candidateSymbol, positions);
  const inputs =
    input.decisionInputs !== undefined ? input.decisionInputs : resolveBuyDecisionInputs(candidate);
  const listingRole = candidateListingRole(candidate);
  const issuerListings = mergeIssuerListings(
    [
      ...(await loadIssuerListings(input.provider, inputs.isin)),
      ...sameCompanyListings(candidate, companies),
    ],
    listingRole
  );
  const disclosures = await loadDisclosures(input.provider, candidateSymbol);
  const thesis = await loadOpenThesis(input, candidateSymbol);
  return {
    account,
    positions,
    openOrders,
    companies,
    candidate,
    inputs,
    issuerListings,
    listingRole,
    disclosures,
    thesis,
  };
}

/** Candidate for the buy gate, stamped with an active post-sale cooldown. */
function gateCandidate(candidate, candidateSymbol, saleCooldown) {
  if (!saleCooldown) return candidate;
  return {
    ...(candidate || {}),
    symbol: candidateSymbol,
    cooldownUntil: saleCooldown.cooldownUntil,
  };
}

/**
 * Load book, filings, ADV, concentration, and thesis, then merge the five entry checks.
 * Sells skip. Unknown facts block. The preview gate re-runs this; the tool does not replace it.
 *
 * @param {{
 *   order: object,
 *   topUp?: boolean, fill up a holding: it may be held, but never at a loss
 *   broker?: object,
 *   provider?: object,
 *   userId?: string,
 *   limits?: object,
 *   now?: Date,
 * }} input
 */
export async function evaluateEntryDecision(input = {}) {
  const order = input.order || {};
  const limits = { ...ENTRY_DEFAULTS, ...(input.limits || {}) };
  const preflight = entryPreflight(input, order, limits);
  if (preflight.exit) return preflight.exit;
  const { candidateSymbol } = preflight;

  const facts = await loadEntryFacts(input, candidateSymbol);
  const { account, positions, openOrders, candidate, inputs } = facts;
  const notionalUsd = entryNotionalUsd({ order, account, positions, openOrders, limits });
  const now = input.now instanceof Date ? input.now : new Date();
  const checks = runEntryChecks({
    ...facts,
    candidateSymbol,
    topUp: input.topUp === true,
    notionalUsd,
    equityUsd: entryEquityUsd(account, limits),
    limits,
    now,
  });
  const reasons = checkReasons(checks);

  const { policy, avoidSymbols } = await loadPolicyMemory(input);
  reasons.push(
    ...policyEntryReasons({
      symbol: candidateSymbol,
      checkReasons: reasons,
      policy,
      avoidSymbols,
      now,
    })
  );

  // IBKR refused this exchange for the account (permission, market data, regulation).
  if (activeVenueCooldown(candidateSymbol, now)) reasons.push("ibkr_venue_cooldown");
  if (activeContractCooldown(candidateSymbol, now)) reasons.push(CONTRACT_NO_MATCH);
  const saleCooldown = activeSaleCooldown(candidateSymbol, now);
  const gate = buyGate({
    candidate: gateCandidate(candidate, candidateSymbol, saleCooldown),
    reasons,
    now,
    saleCooldown,
  });
  return {
    ok: gate.allowed,
    buyGate: gate.allowed,
    reasons: gate.reasons,
    checks,
    inputs,
    skipped: false,
    candidateSymbol,
    notionalUsd,
  };
}

/**
 * Append entry reasons onto an existing risk-gate result for BUY orders.
 *
 * @param {object} risk
 * @param {object} entry
 */
export function mergeEntryIntoRisk(risk, entry) {
  if (!entry || entry.skipped || entry.ok) {
    return { ...risk, entryDecision: entry || null };
  }
  const reasons = [...(risk.reasons || []), ...entry.reasons];
  return {
    ...risk,
    allowed: false,
    reasons,
    entryDecision: entry,
  };
}
