import { BUYDY_TO_IBKR_EXCHANGE_MAP } from "../config.js";
import { normalizeCurrencyPairMatch } from "../safety/currencyUnits.js";
import { ibkrError } from "../shared/ibkrError.js";
import { upperTrim } from "../shared/text.js";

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

function comparableTicker(text) {
  return upperTrim(text)
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^0+(?=\d)/, "");
}

/**
 * A ticker search also returns other companies whose name starts with the ticker. Only the row
 * with this exact ticker counts: BBVA's `BOY` once resolved to Boyd Group, and `ET` to Eaton.
 */
function carriesTicker(item, ticker) {
  const symbol = upperTrim(item?.symbol);
  // `6121 STK@TPEX` rows put the ticker in the header and `STK` in `symbol`.
  const shown = symbol === "STK" ? String(item?.companyHeader || "").split(" ")[0] : symbol;
  return !shown || comparableTicker(shown) === comparableTicker(ticker);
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
 * @param {{ requestIbkr: Function, rememberConidSymbol: Function, conidToSymbol?: Map<number, string> }} deps
 */
export function createInstrumentResolver({
  requestIbkr,
  rememberConidSymbol,
  conidToSymbol = new Map(),
}) {
  /** @type {Map<string, object>} */
  const conidCache = new Map();

  async function searchRows(term) {
    const results = await requestIbkr(
      `/iserver/secdef/search?symbol=${encodeURIComponent(term)}&secType=STK&name=false`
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
    if (cached && (cached.isin || !extras.isin)) return cached;

    const { ticker, exchange } = splitBuydySymbol(normalized);
    const matched = await searchConid(ticker, exchange, extras);
    const identity = {
      buydySymbol: normalized,
      isin: extras.isin || null,
      exchange: exchange || null,
      currency: extras.currency || null,
    };
    const parsedConid = parseIbkrConid(matched?.conid);
    if (!matched || !parsedConid) {
      return { ...identity, conid: null, status: "unresolved" };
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
    };
    conidCache.set(normalized, resolved);
    rememberConidSymbol(resolved.conid, normalized);
    return resolved;
  };
}
