import { upperTrim } from "../shared/text.js";
import { createContractSearch } from "./contractSearch.js";
import { createBuyContractFinder } from "./findBuyContract.js";
import { carriesTicker, parseIbkrConid, pickSecdefCandidate } from "./searchRows.js";
import { splitBuydySymbol, tickerTerms } from "./searchTerms.js";

/**
 * `resolveInstrumentConid`: Buydy symbol → IBKR conid, cached per symbol and pinned in the
 * conid-symbol book.
 *
 * A contract pinned to another Buydy symbol is not resolved again under a second one: Frankfurt's
 * `FSE.F` is the same IBKR contract as a held `TFI.PA`, and the pin names the holding.
 *
 * A buy also passes `identity` (name, FIGI), and `findBuyContract.js` must confirm the company.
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
  const resolvedBySymbol = new Map();
  const search = createContractSearch(requestIbkr);
  const findBuyContract = createBuyContractFinder({ search, lookupFigi });

  async function findListedContract(ticker, exchange, { isin, currency }) {
    const isinTerm = String(isin || "").trim();
    if (isinTerm) {
      const { row, known } = await search.findByIsin(isinTerm, exchange, currency);
      if (row || known) return { row };
    }
    for (const term of tickerTerms(ticker)) {
      const row = pickSecdefCandidate(await search.searchRows(term), exchange, ticker);
      if (row && parseIbkrConid(row.conid)) return { row };
    }
    return { row: null };
  }

  /** The pinned symbol that already owns this contract. A pin whose ticker is wrong owns nothing. */
  function contractOwner(conid, symbol, row) {
    const owner = conidToSymbol.get(conid);
    if (!owner || owner === symbol) return null;
    const isMine = carriesTicker(row, splitBuydySymbol(symbol).ticker);
    return isMine && !carriesTicker(row, splitBuydySymbol(owner).ticker) ? null : owner;
  }

  /** A contract only its ticker found is looked up again once an ISIN or a buy asks. */
  function savedAnswer(symbol, extras) {
    const saved = resolvedBySymbol.get(symbol);
    if (!saved) return null;
    const settled = saved.isin || saved.verified;
    return settled || (!extras.isin && !extras.identity) ? saved : null;
  }

  return async function resolveInstrumentConid(buydySymbol, extras = {}) {
    const symbol = upperTrim(buydySymbol);
    if (!symbol) throw new Error("buydySymbol is required for resolveInstrumentConid");
    const saved = savedAnswer(symbol, extras);
    if (saved) return saved;

    const { ticker, exchange } = splitBuydySymbol(symbol);
    const find = extras.identity ? findBuyContract : findListedContract;
    const { row, score, reason, conflicts, candidates } = await find(ticker, exchange, extras);
    const asked = {
      buydySymbol: symbol,
      isin: extras.isin || null,
      exchange: exchange || null,
      currency: extras.currency || null,
    };
    const unresolved = { ...asked, conid: null, status: "unresolved" };
    if (!row) {
      return reason
        ? {
            ...unresolved,
            matchReason: reason,
            conflicts: conflicts || [],
            candidates: candidates || [],
          }
        : unresolved;
    }
    const conid = parseIbkrConid(row.conid);
    const pinnedTo = contractOwner(conid, symbol, row);
    if (pinnedTo) return { ...unresolved, pinnedTo };

    const resolved = {
      ...asked,
      conid,
      companyName: row.companyName || row.companyHeader || null,
      status: "resolved",
      ...(extras.identity ? { verified: true, matchScore: score ?? null } : {}),
    };
    resolvedBySymbol.set(symbol, resolved);
    rememberConidSymbol(conid, symbol);
    return resolved;
  };
}
