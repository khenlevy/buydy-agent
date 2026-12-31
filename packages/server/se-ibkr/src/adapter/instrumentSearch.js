import logger from "@buydy/se-logger";
import { BUYDY_TO_IBKR_EXCHANGE_MAP } from "../config.js";
import { normalizeCurrencyPairMatch } from "../safety/currencyUnits.js";
import { ibkrError } from "../shared/ibkrError.js";
import { upperTrim } from "../shared/text.js";
import {
  bestContract,
  comparableTicker,
  rowCompanyName,
  scoreContract,
} from "./instrumentMatch.js";

/** `"BRK.B.US"` → `{ ticker: "BRK.B", exchange: "US" }`; no dot → empty exchange. */
export function splitBuydySymbol(buydySymbol) {
  const raw = upperTrim(buydySymbol);
  if (!raw.includes(".")) {
    return { ticker: raw, exchange: "" };
  }
  const parts = raw.split(".");
  const exchange = parts.pop() || "";
  const ticker = parts.join(".");
  return { ticker, exchange };
}

/** ISIN first, then the ticker, then (SEHK/Asian numeric tickers) the ticker without leading zeros. */
export function buildSecdefSearchTerms(ticker, isin) {
  const searchTerms = [];
  if (isin && String(isin).trim()) {
    searchTerms.push(String(isin).trim());
  }
  if (ticker) {
    searchTerms.push(ticker);
    // Strip leading zeros for SEHK/Asian numeric tickers only if exact ticker misses
    if (/^0+\d+$/.test(ticker)) {
      searchTerms.push(ticker.replace(/^0+/, ""));
    }
  }
  return searchTerms;
}

function candidateHeader(item) {
  const conidVenue =
    typeof item?.conid === "string" && item.conid.includes("@")
      ? item.conid.slice(item.conid.indexOf("@") + 1)
      : "";
  return String(
    `${item?.companyHeader || ""} ${item?.companyName || ""} ${item?.description || ""} ${conidVenue}`
  ).toUpperCase();
}

/** Parse an IBKR conid (`799352416` or `"799352416@TPEX"`) into a positive integer, or null. */
export function parseIbkrConid(rawConid) {
  if (typeof rawConid === "number") {
    return Number.isSafeInteger(rawConid) && rawConid > 0 ? rawConid : null;
  }
  if (typeof rawConid !== "string") return null;
  const head = rawConid.trim().split("@")[0];
  if (!/^\d+$/.test(head)) return null;
  const parsed = Number(head);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Drops event/forecast contracts and anything whose sections list no STK/ETF. */
function isEquityCandidate(item) {
  const header = candidateHeader(item);
  if (header.includes("FORECASTX") || header.includes("EVENT")) return false;
  if (Array.isArray(item.sections) && item.sections.length > 0) {
    return item.sections.some((sec) => {
      const st = String(sec?.secType || "").toUpperCase();
      return st === "STK" || st === "ETF";
    });
  }
  return true;
}

/** `FWB2`, `IBIS2` and `SWB2` are second segments of the same exchange. */
function namesExchange(venues, expected) {
  return venues.some((venue) => expected.includes(venue) || expected.includes(venue.slice(0, -1)));
}

/**
 * Venues a search row names: `NAME (VENUE)`, `1234@VENUE`, `description`, and its sections. The
 * company name is left out: `IBM` is not a Madrid (`BM`) listing.
 */
function candidateVenues(item) {
  const header = String(item?.companyHeader || "");
  const texts = [
    /\(([^()]+)\)\s*$/.exec(header)?.[1],
    ...[header, item?.companyName, item?.conid].map((text) => String(text || "").split("@")[1]),
    item?.description,
    ...(Array.isArray(item?.sections) ? item.sections.map((section) => section?.exchange) : []),
  ];
  return texts.flatMap((text) =>
    String(text || "")
      .toUpperCase()
      .split(/[^A-Z0-9.]+/)
      .filter(Boolean)
  );
}

/**
 * A ticker search also returns other companies whose name starts with the ticker. Only the row
 * with this exact ticker counts: BBVA's `BOY` once resolved to Boyd Group, and `ET` to Eaton.
 */
function carriesTicker(item, ticker) {
  const shown = rowTicker(item);
  return !shown || comparableTicker(shown) === comparableTicker(ticker);
}

/** `6121 STK@TPEX` rows put the ticker in the header and `STK` in `symbol`. */
function rowTicker(item) {
  const symbol = upperTrim(item?.symbol);
  return symbol === "STK" ? String(item?.companyHeader || "").split(" ")[0] : symbol;
}

function equityRows(results) {
  return (Array.isArray(results) ? results : []).filter(isEquityCandidate);
}

/**
 * Best `/iserver/secdef/search` candidate for a Buydy exchange suffix, or null.
 *
 * @param {unknown} results
 * @param {string} buydyExchange
 * @param {string|null} [ticker] set for a ticker search: the row must carry this ticker
 */
export function pickSecdefCandidate(results, buydyExchange, ticker = null) {
  const equityCandidates = equityRows(results).filter(
    (item) => ticker == null || carriesTicker(item, ticker)
  );
  const expectedIbkrExchanges = BUYDY_TO_IBKR_EXCHANGE_MAP[buydyExchange] || [];
  if (expectedIbkrExchanges.length > 0) {
    return (
      equityCandidates.find((item) =>
        namesExchange(candidateVenues(item), expectedIbkrExchanges)
      ) || null
    );
  }
  return equityCandidates[0] || null;
}

function isNoContractsFoundPayload(results) {
  return (
    Boolean(results) &&
    typeof results === "object" &&
    !Array.isArray(results) &&
    typeof results.error === "string" &&
    results.error.toLowerCase().includes("no contracts found")
  );
}

/**
 * `resolveInstrumentConid`: Buydy symbol (+ optional ISIN) → IBKR conid via
 * `/iserver/secdef/search`, cached per symbol and pinned in the conid-symbol book.
 *
 * A contract pinned to another Buydy symbol is not resolved again under a second one: Frankfurt's
 * `FSE.F` is the same IBKR contract as a held `TFI.PA`, and the pin names the holding.
 *
 * A buy also passes `identity` (name, FIGI). When the ISIN did not find the contract, the best
 * match of `instrumentMatch.js` must confirm it: a ticker alone is not enough to spend money on.
 * Sells and reads pass no `identity` and keep the ticker match.
 *
 * @param {{ requestIbkr: Function, rememberConidSymbol: Function, conidToSymbol?: Map<number, string>, lookupFigi?: Function }} deps
 */
export function createInstrumentResolver({
  requestIbkr,
  rememberConidSymbol,
  conidToSymbol = new Map(),
  lookupFigi = async () => null,
}) {
  /** @type {Map<string, object>} */
  const conidCache = new Map();

  async function searchRows(term, byName = false) {
    const results = await requestIbkr(
      `/iserver/secdef/search?symbol=${encodeURIComponent(term)}&secType=STK&name=${byName}`
    );
    if (isNoContractsFoundPayload(results)) return [];
    if (!Array.isArray(results)) {
      throw ibkrError("Invalid IBKR contract search response", "IBKR_CONTRACT_SEARCH_RESPONSE");
    }
    return results;
  }

  /**
   * A search row names the primary exchange only. Aperam reads `(AEB)`, yet its contract also
   * trades in Madrid and Frankfurt, which `valid_exchanges` lists.
   */
  async function matchByValidExchange(rows, exchange, currency) {
    const expected = BUYDY_TO_IBKR_EXCHANGE_MAP[exchange] || [];
    if (!expected.length || !currency) return null;
    for (const item of equityRows(rows)) {
      const conid = parseIbkrConid(item.conid);
      if (!conid) continue;
      const info = await requestIbkr(`/iserver/contract/${conid}/info`);
      const venues = upperTrim(info?.valid_exchanges).split(",");
      if (
        info?.currency &&
        normalizeCurrencyPairMatch(info.currency, currency) &&
        namesExchange(venues, expected)
      ) {
        return item;
      }
    }
    return null;
  }

  /** Rows on the wanted exchange with the wanted ticker: by ticker, class spelling, then name. */
  async function buyCandidates(ticker, exchange, name) {
    const venues = BUYDY_TO_IBKR_EXCHANGE_MAP[exchange] || [];
    const searches = [
      ...buildSecdefSearchTerms(ticker).map((term) => [term, false]),
      ...(/[-.]/.test(ticker) ? [[ticker.replace(/[-.]/g, " "), false]] : []),
      ...(name ? [[name, true]] : []),
    ];
    for (const [term, byName] of searches) {
      const byConid = new Map();
      for (const row of equityRows(await searchRows(term, byName))) {
        const conid = parseIbkrConid(row.conid);
        if (!conid || !rowTicker(row) || !carriesTicker(row, ticker)) continue;
        if (namesExchange(candidateVenues(row), venues)) byConid.set(conid, row);
      }
      if (byConid.size) return byConid;
    }
    return new Map();
  }

  /** Best match for a buy the ISIN did not settle: every fact both sides hold is compared. */
  async function searchVerified(ticker, exchange, { isin, currency, identity }) {
    const wanted = { ticker, name: identity.name, currency, hasIsin: Boolean(isin) };
    const rows = await buyCandidates(ticker, exchange, identity.name);
    if (!rows.size) return { matched: null, reason: "no_match", conflicts: [] };
    const figiRecord = identity.figi ? await lookupFigi(identity.figi) : null;
    const scored = [];
    for (const [conid, row] of rows) {
      const info = await requestIbkr(`/iserver/contract/${conid}/info`);
      const contract = {
        ticker: rowTicker(row),
        name: info?.company_name || rowCompanyName(row),
        currency: info?.currency || null,
        type: info?.instrument_type || null,
      };
      scored.push({ conid, row, ...scoreContract(wanted, contract, figiRecord) });
    }
    const { match, reason, conflicts } = bestContract(scored);
    if (!match) {
      logger.warn("[ibkr] no contract is certain to be this company; buy refused", {
        action: "matchInstrument",
        reason: `ibkr_identity_${reason}`,
        symbol: `${ticker}.${exchange}`,
        figi: identity.figi || null,
        conflicts,
        conids: scored.map((row) => row.conid),
      });
    }
    return { matched: match?.row || null, score: match?.score ?? null, reason, conflicts };
  }

  async function searchByIsin(exchange, { isin, currency }) {
    const rows = await searchRows(isin);
    const matched =
      pickSecdefCandidate(rows, exchange) || (await matchByValidExchange(rows, exchange, currency));
    const known = equityRows(rows).some((row) => parseIbkrConid(row.conid));
    return { matched: matched && parseIbkrConid(matched.conid) ? matched : null, known };
  }

  async function searchForBuy(ticker, exchange, extras) {
    const isin = String(extras.isin || "").trim();
    if (isin) {
      const { matched, known } = await searchByIsin(exchange, { ...extras, isin });
      if (matched) return { matched };
      // IBKR knows this ISIN, not on this exchange: the same ticker there is another company.
      if (known) return { matched: null, reason: "no_match", conflicts: [] };
    }
    return searchVerified(ticker, exchange, extras);
  }

  async function searchConid(ticker, exchange, { isin, currency }) {
    const isinTerm = String(isin || "").trim();
    for (const term of buildSecdefSearchTerms(ticker, isin)) {
      const rows = await searchRows(term);
      const byIsin = term === isinTerm;
      const matched =
        pickSecdefCandidate(rows, exchange, byIsin ? null : ticker) ||
        (byIsin ? await matchByValidExchange(rows, exchange, currency) : null);
      if (matched && parseIbkrConid(matched.conid)) return matched;
      // IBKR knows this ISIN, not on this exchange: the same ticker there is another company.
      if (byIsin && equityRows(rows).some((row) => parseIbkrConid(row.conid))) return null;
    }
    return null;
  }

  /** The pinned symbol that already owns this contract. A pin whose ticker is wrong owns nothing. */
  function contractOwner(conid, normalized, matched) {
    const owner = conidToSymbol.get(conid);
    if (!owner || owner === normalized) return null;
    const isMine = carriesTicker(matched, splitBuydySymbol(normalized).ticker);
    return isMine && !carriesTicker(matched, splitBuydySymbol(owner).ticker) ? null : owner;
  }

  return async function resolveInstrumentConid(buydySymbol, extras = {}) {
    const normalized = upperTrim(buydySymbol);
    if (!normalized) {
      throw new Error("buydySymbol is required for resolveInstrumentConid");
    }
    const cached = conidCache.get(normalized);
    // A contract found by ticker alone is checked again once the ISIN is known.
    // A buy also re-checks a contract that only its ticker found.
    const settled = cached?.isin || cached?.verified;
    if (cached && (settled || (!extras.isin && !extras.identity))) return cached;

    const { ticker, exchange } = splitBuydySymbol(normalized);
    const found = extras.identity
      ? await searchForBuy(ticker, exchange, extras)
      : { matched: await searchConid(ticker, exchange, extras) };
    const { matched } = found;
    const identity = {
      buydySymbol: normalized,
      isin: extras.isin || null,
      exchange: exchange || null,
      currency: extras.currency || null,
    };
    const parsedConid = parseIbkrConid(matched?.conid);
    if (!matched || !parsedConid) {
      return {
        ...identity,
        conid: null,
        status: "unresolved",
        ...(found.reason ? { matchReason: found.reason, conflicts: found.conflicts } : {}),
      };
    }
    const pinnedTo = contractOwner(parsedConid, normalized, matched);
    if (pinnedTo) {
      return { ...identity, conid: null, status: "unresolved", pinnedTo };
    }

    const resolved = {
      ...identity,
      conid: parsedConid,
      companyName: matched.companyName || matched.companyHeader || null,
      status: "resolved",
      ...(extras.identity ? { verified: true, matchScore: found.score ?? null } : {}),
    };
    conidCache.set(normalized, resolved);
    rememberConidSymbol(resolved.conid, normalized);
    return resolved;
  };
}
