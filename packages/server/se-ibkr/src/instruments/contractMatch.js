import { normalizeCurrencyPairMatch } from "../safety/currencyUnits.js";
import { upperTrim } from "../shared/text.js";
import { nameSimilarity, plainName } from "./companyName.js";
import { comparableTicker } from "./searchRows.js";

/**
 * Which IBKR contract is this company? Pure scoring, no requests.
 *
 * An ISIN identifies the share on its own. EODHD stopped sending US ISINs in December 2026, so a
 * stock without one needs three sources to agree: our data, OpenFIGI's record for its FIGI, and
 * IBKR's contract. A conflict refuses the contract, and so does a tie between two of them.
 */

const NAME_MATCH = 0.6;
const WEIGHTS = Object.freeze({ ticker: 30, name: 40, figi: 30 });
/** Products written on a company, never the company itself. */
const DERIVED_WORDS = /\b(CDR|OPTS|BULL|BEAR|LEVERAGED|HEDGED|WEEKLYPAY|WARRANT|RIGHTS|2X|3X)\b/;

export const MATCH_REASONS = Object.freeze({
  noMatch: "ibkr_contract_no_match",
  mismatch: "ibkr_identity_mismatch",
  /** Everything read agrees, but OpenFIGI gave no answer: try again later. */
  unverified: "ibkr_identity_unverified",
  ambiguous: "ibkr_identity_ambiguous",
  unmapped: "ibkr_exchange_unmapped",
});

/**
 * Does OpenFIGI's record describe the stock we mean? `null` when there is no record to compare.
 *
 * @param {{ ticker: string, name?: string|null }} wanted
 * @param {{ ticker?: string, name?: string }|null} figiRecord
 */
export function figiAgrees(wanted, figiRecord) {
  if (!figiRecord) return null;
  return (
    comparableTicker(figiRecord.ticker) === comparableTicker(wanted.ticker) &&
    nameSimilarity(figiRecord.name, wanted.name) >= NAME_MATCH
  );
}

function currencyConflict(wanted, contract) {
  if (!contract.currency || !wanted.currency) return "currency_unknown";
  return normalizeCurrencyPairMatch(contract.currency, wanted.currency) ? null : "currency";
}

/** Without an ISIN, something outside our own data must confirm the company. */
function shareIdConflict(wanted, figi) {
  if (figi === false) return "figi";
  if (figi === true || wanted.hasIsin) return null;
  return wanted.hasFigi ? "figi_unavailable" : "share_id_missing";
}

function isDerivedProduct(wanted, contract) {
  return (
    DERIVED_WORDS.test(plainName(contract.name)) && !DERIVED_WORDS.test(plainName(wanted.name))
  );
}

/**
 * @param {{ ticker: string, name?: string|null, currency?: string|null, hasIsin?: boolean, hasFigi?: boolean }} wanted
 * @param {{ ticker: string, name: string, currency?: string|null, type?: string|null }} contract
 * @param {{ ticker?: string, name?: string }|null} [figiRecord]
 * @returns {{ accepted: boolean, score: number, conflicts: string[] }}
 */
export function scoreContract(wanted, contract, figiRecord = null) {
  const sameTicker = comparableTicker(contract.ticker) === comparableTicker(wanted.ticker);
  const similarity = nameSimilarity(wanted.name, contract.name);
  const figi = figiAgrees(wanted, figiRecord);
  const conflicts = [
    sameTicker ? null : "ticker",
    similarity >= NAME_MATCH ? null : "name",
    isDerivedProduct(wanted, contract) ? "derived_product" : null,
    contract.type && upperTrim(contract.type) !== "STK" ? "type" : null,
    currencyConflict(wanted, contract),
    shareIdConflict(wanted, figi),
  ].filter(Boolean);
  const score =
    (sameTicker ? WEIGHTS.ticker : 0) + WEIGHTS.name * similarity + (figi ? WEIGHTS.figi : 0);
  return { accepted: conflicts.length === 0, score: Math.round(score), conflicts };
}

/**
 * The one accepted contract with the highest score. Two different contracts at the same score
 * are a tie, and a tie is refused.
 *
 * @param {Array<{ conid: number, accepted: boolean, score: number, conflicts: string[] }>} scored
 */
export function bestContract(scored) {
  const refused = (reason, conflicts = []) => ({ match: null, reason, conflicts });
  const [best, next] = [...scored].sort(
    (a, b) => Number(b.accepted) - Number(a.accepted) || b.score - a.score
  );
  if (!best) return refused(MATCH_REASONS.noMatch);
  if (!best.accepted) {
    const onlyFigiUnread = best.conflicts.every((code) => code === "figi_unavailable");
    return refused(
      onlyFigiUnread ? MATCH_REASONS.unverified : MATCH_REASONS.mismatch,
      best.conflicts
    );
  }
  if (next?.accepted && next.score === best.score && next.conid !== best.conid) {
    return refused(MATCH_REASONS.ambiguous);
  }
  return { match: best, reason: null, conflicts: [] };
}
