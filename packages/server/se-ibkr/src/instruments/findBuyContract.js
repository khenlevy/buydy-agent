import { MATCH_REASONS, bestContract, scoreContract } from "./contractMatch.js";
import {
  carriesTicker,
  equityRows,
  ibkrVenues,
  namesExchange,
  parseIbkrConid,
  rowCompanyName,
  rowTicker,
  rowVenues,
} from "./searchRows.js";
import { nameTerm, shareClassTerms, tickerTerms } from "./searchTerms.js";

/**
 * The contract a buy may spend money on. The ISIN settles it when IBKR knows it. Otherwise every
 * fact both sides hold is compared (`contractMatch.js`): a ticker alone is not enough.
 *
 * @param {{ search: ReturnType<import("./contractSearch.js").createContractSearch>, lookupFigi: Function }} deps
 */
export function createBuyContractFinder({ search, lookupFigi }) {
  /** Rows with the wanted ticker on the wanted exchange: by ticker, class spelling, then name. */
  async function findCandidates(ticker, exchange, name) {
    const venues = ibkrVenues(exchange);
    const searches = [
      ...[...tickerTerms(ticker), ...shareClassTerms(ticker)].map((term) => ({ term })),
      ...(name ? [{ term: nameTerm(name), byName: true }] : []),
    ];
    for (const { term, byName } of searches) {
      const byConid = new Map();
      for (const row of equityRows(await search.searchRows(term, { byName }))) {
        const conid = parseIbkrConid(row.conid);
        if (!conid || !rowTicker(row) || !carriesTicker(row, ticker)) continue;
        if (namesExchange(rowVenues(row), venues)) byConid.set(conid, row);
      }
      if (byConid.size) return byConid;
    }
    return new Map();
  }

  async function readContract(conid, row) {
    const info = await search.contractInfo(conid);
    return {
      ticker: rowTicker(row),
      name: info?.company_name || rowCompanyName(row),
      currency: info?.currency || null,
      type: info?.instrument_type || null,
    };
  }

  async function matchByFacts(ticker, exchange, { isin, currency, identity }) {
    const rows = await findCandidates(ticker, exchange, identity.name);
    const figiRecord = rows.size && identity.figi ? await lookupFigi(identity.figi) : null;
    const wanted = {
      ticker,
      name: identity.name,
      currency,
      hasIsin: Boolean(isin),
      hasFigi: Boolean(identity.figi),
    };
    const scored = [];
    for (const [conid, row] of rows) {
      const contract = await readContract(conid, row);
      scored.push({ conid, row, contract, ...scoreContract(wanted, contract, figiRecord) });
    }
    const { match, reason, conflicts } = bestContract(scored);
    if (match) return { row: match.row, score: match.score };
    const candidates = scored.map(({ conid, contract }) => ({ conid, ...contract }));
    return { row: null, reason, conflicts, candidates };
  }

  /**
   * @param {string} ticker
   * @param {string} exchange
   * @param {{ isin?: string, currency?: string, identity: { name?: string, figi?: string } }} stock
   * @returns {Promise<{ row: object|null, score?: number, reason?: string, conflicts?: string[], candidates?: object[] }>}
   */
  return async function findBuyContract(ticker, exchange, stock) {
    // Without IBKR's venue codes the exchange cannot be checked, so no contract is certain.
    if (!ibkrVenues(exchange).length) return { row: null, reason: MATCH_REASONS.unmapped };
    const isin = String(stock.isin || "").trim();
    if (isin) {
      const { row, known } = await search.findByIsin(isin, exchange, stock.currency);
      if (row) return { row };
      if (known) return { row: null, reason: MATCH_REASONS.noMatch };
    }
    return matchByFacts(ticker, exchange, { ...stock, isin });
  };
}
