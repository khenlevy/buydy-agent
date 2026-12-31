import { normalizeCurrencyPairMatch } from "../safety/currencyUnits.js";
import { ibkrError } from "../shared/ibkrError.js";
import { upperTrim } from "../shared/text.js";
import {
  equityRows,
  ibkrVenues,
  namesExchange,
  parseIbkrConid,
  pickSecdefCandidate,
} from "./searchRows.js";

function saysNothingFound(payload) {
  return (
    typeof payload?.error === "string" && payload.error.toLowerCase().includes("no contracts found")
  );
}

/** The gateway reads the resolver needs. Any answer it cannot read throws. */
export function createContractSearch(requestIbkr) {
  async function searchRows(term, { byName = false } = {}) {
    const rows = await requestIbkr(
      `/iserver/secdef/search?symbol=${encodeURIComponent(term)}&secType=STK&name=${byName}`
    );
    if (saysNothingFound(rows)) return [];
    if (!Array.isArray(rows)) {
      throw ibkrError("Invalid IBKR contract search response", "IBKR_CONTRACT_SEARCH_RESPONSE");
    }
    return rows;
  }

  const contractInfo = (conid) => requestIbkr(`/iserver/contract/${conid}/info`);

  /**
   * A search row names the primary exchange only. Aperam reads `(AEB)`, yet its contract also
   * trades in Madrid and Frankfurt, which `valid_exchanges` lists.
   */
  async function rowTradingOn(rows, exchange, currency) {
    const expected = ibkrVenues(exchange);
    if (!expected.length || !currency) return null;
    for (const row of equityRows(rows)) {
      const conid = parseIbkrConid(row.conid);
      if (!conid) continue;
      const info = await contractInfo(conid);
      const venues = upperTrim(info?.valid_exchanges).split(",");
      const sameCurrency = info?.currency && normalizeCurrencyPairMatch(info.currency, currency);
      if (sameCurrency && namesExchange(venues, expected)) return row;
    }
    return null;
  }

  /**
   * The row for an ISIN on this exchange. `known` is true when IBKR lists the ISIN anywhere:
   * then the same ticker on this exchange is another company, and nobody may fall back to it.
   */
  async function findByIsin(isin, exchange, currency) {
    const rows = await searchRows(isin);
    const row =
      pickSecdefCandidate(rows, exchange) || (await rowTradingOn(rows, exchange, currency));
    return {
      row: row && parseIbkrConid(row.conid) ? row : null,
      known: equityRows(rows).some((item) => parseIbkrConid(item.conid)),
    };
  }

  return { searchRows, contractInfo, findByIsin };
}
