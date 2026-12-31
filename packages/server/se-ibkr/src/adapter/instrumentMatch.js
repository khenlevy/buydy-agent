import { normalizeCurrencyPairMatch } from "../safety/currencyUnits.js";
import { upperTrim } from "../shared/text.js";

/**
 * Which IBKR contract is this company? Pure scoring, no requests.
 *
 * An ISIN identifies the share on its own. EODHD stopped sending US ISINs in December 2026, so a
 * stock without one needs three sources to agree: our data, OpenFIGI's record for its FIGI, and
 * IBKR's contract. A conflict refuses the contract, and so does a tie between two of them.
 */

const NAME_MATCH = 0.6;
const WEIGHTS = Object.freeze({ ticker: 30, name: 40, figi: 30 });

const LEGAL_WORDS = new Set(
  (
    "THE INC INCORPORATED CORP CORPORATION CO COMPANY COS LTD LIMITED PLC SA AG NV SE ASA AB AS " +
    "SPA OYJ KGAA LLC LP HOLDING HOLDINGS HLDG HLDGS GROUP GRP CL CLASS COM NEW ADR ADS SPONS " +
    "SPONSORED ORD SHS REG AND DE CIA COMPANIA"
  ).split(" ")
);
/** Products written on a company, never the company itself. */
const DERIVED_WORDS = /\b(CDR|OPTS|BULL|BEAR|LEVERAGED|HEDGED|WEEKLYPAY|WARRANT|RIGHTS|2X|3X)\b/;

/** Ticker without punctuation or leading zeros: `BRK-B`, `BRK.B`, `BRK/B` and `BRK B` are one. */
export function comparableTicker(text) {
  return upperTrim(text)
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^0+(?=\d)/, "");
}

/** Company name of an IBKR row: `CVS HEALTH CORP (NYSE)` → `CVS HEALTH CORP`. */
export function rowCompanyName(item) {
  return String(item?.companyName || item?.companyHeader || "")
    .replace(/\s*\([^()]*\)\s*$/, "")
    .trim();
}

function plainName(name) {
  return String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/&AMP;/g, "&")
    .replace(/[.'’]/g, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function nameWords(name) {
  const words = plainName(name).split(" ").filter(Boolean);
  // A one-letter tail is a share class; the ticker already tells those apart.
  const kept = words.filter((word, i) => !LEGAL_WORDS.has(word) && (word.length > 1 || i === 0));
  return kept.length ? kept : words;
}

/** `FINL` for `FINANCIAL`, `RES` for `RESOURCES`: same start, letters in the same order. */
function abbreviates(a, b) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short === long) return true;
  if (short.length < 3 || short.slice(0, 2) !== long.slice(0, 2)) return false;
  let at = 0;
  for (const letter of long) if (letter === short[at]) at += 1;
  return at === short.length;
}

/** Share of words two company names have in common, 0 to 1. Legal forms do not count. */
export function nameSimilarity(a, b) {
  const left = nameWords(a);
  const right = nameWords(b);
  if (!left.length || !right.length) return 0;
  const free = [...right];
  let shared = 0;
  for (const word of left) {
    const at = free.findIndex((other) => abbreviates(word, other));
    if (at < 0) continue;
    free.splice(at, 1);
    shared += 1;
  }
  return (2 * shared) / (left.length + right.length);
}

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

/**
 * @param {{ ticker: string, name?: string|null, currency?: string|null, hasIsin?: boolean }} wanted
 * @param {{ ticker: string, name: string, currency?: string|null, type?: string|null }} contract
 * @param {{ ticker?: string, name?: string }|null} [figiRecord]
 * @returns {{ accepted: boolean, score: number, conflicts: string[] }}
 */
export function scoreContract(wanted, contract, figiRecord = null) {
  const conflicts = [];
  const sameTicker = comparableTicker(contract.ticker) === comparableTicker(wanted.ticker);
  const similarity = nameSimilarity(wanted.name, contract.name);
  const figi = figiAgrees(wanted, figiRecord);

  if (!sameTicker) conflicts.push("ticker");
  if (similarity < NAME_MATCH) conflicts.push("name");
  if (DERIVED_WORDS.test(plainName(contract.name)) && !DERIVED_WORDS.test(plainName(wanted.name))) {
    conflicts.push("derived_product");
  }
  if (contract.type && upperTrim(contract.type) !== "STK") conflicts.push("type");
  if (!contract.currency || !wanted.currency) conflicts.push("currency_unknown");
  else if (!normalizeCurrencyPairMatch(contract.currency, wanted.currency)) {
    conflicts.push("currency");
  }
  if (figi === false) conflicts.push("figi");
  // Without an ISIN nothing outside our own data has confirmed the company yet.
  if (figi === null && !wanted.hasIsin) conflicts.push("figi_unavailable");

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
  const ranked = [...scored].sort(
    (a, b) => Number(b.accepted) - Number(a.accepted) || b.score - a.score
  );
  const [best, next] = ranked;
  if (!best) return { match: null, reason: "no_match", conflicts: [] };
  if (!best.accepted) return { match: null, reason: "mismatch", conflicts: best.conflicts };
  if (next?.accepted && next.score === best.score && next.conid !== best.conid) {
    return { match: null, reason: "ambiguous", conflicts: [] };
  }
  return { match: best, reason: null, conflicts: [] };
}
