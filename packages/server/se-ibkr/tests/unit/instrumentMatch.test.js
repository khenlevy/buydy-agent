import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bestContract,
  figiAgrees,
  nameSimilarity,
  scoreContract,
} from "../../src/adapter/instrumentMatch.js";
import { createInstrumentResolver } from "../../src/adapter/instrumentSearch.js";
import { createFigiLookup } from "../../src/adapter/openFigi.js";
import { readContractLot } from "../../src/adapter/contractLot.js";

// Rows and contracts read live from the gateway on 2026-12-31.
const row = (conid, companyHeader, symbol) => ({
  conid: String(conid),
  companyHeader,
  companyName: null,
  symbol,
  description: null,
  sections: [],
});
const contract = (company_name, currency = "USD", instrument_type = "STK") => ({
  company_name,
  currency,
  instrument_type,
});
const MTDR_FIGI = { ticker: "MTDR", name: "MATADOR RESOURCES CO" };
const mtdr = { name: "Matador Resources Company", figi: "BBG000JCPGZ1" };

function resolverFor({ search, info, figi = null, conidToSymbol }) {
  const asked = [];
  const resolve = createInstrumentResolver({
    requestIbkr: async (path) => {
      const term = /symbol=([^&]+)/.exec(path)?.[1];
      if (!term) return info[/contract\/(\d+)\/info/.exec(path)[1]];
      asked.push(decodeURIComponent(term));
      return search[decodeURIComponent(term)] || { error: "No contracts found" };
    },
    rememberConidSymbol: () => {},
    conidToSymbol,
    lookupFigi: async () => figi,
  });
  return { resolve, asked };
}
const mtdrIbkr = {
  search: {
    MTDR: [
      row(101694297, "MATADOR RESOURCES CO (NYSE)", "MTDR"),
      row(619270645, "MATADOR RESOURCES CO (MEXI)", "MTDR"),
    ],
  },
  info: { 101694297: contract("MATADOR RESOURCES CO") },
};

test("company names match across legal forms and abbreviations, not across companies", () => {
  const same = [
    ["Matador Resources Company", "MATADOR RESOURCES CO"],
    ["Corebridge Financial Inc.", "COREBRIDGE FINL INC"],
    ["Berkshire Hathaway Inc", "BERKSHIRE HATHAWAY INC-CL B"],
    ["TÉLÉVISION FRANÇAISE 1", "TELEVISION FRANCAISE (T.F.1)"],
    ["CVS Health Corp", "CVS HEALTH CORP"],
    ["Compania de Minas Buenaventura SAA ADR", "CIA DE MINAS BUENAVENTUR-ADR"],
  ];
  const other = [
    ["Energy Transfer LP", "EATON CORP PLC"],
    ["Boyd Group Services", "BODYCOTE PLC"],
    ["Banco Bilbao Vizcaya Argentaria", "BOYD GROUP SERVICES INC"],
    ["American Airlines Group", "AMERICAN EXPRESS CO"],
    ["", "ANY COMPANY"],
  ];
  for (const [a, b] of same) assert.ok(nameSimilarity(a, b) >= 0.6, `${a} = ${b}`);
  for (const [a, b] of other) assert.ok(nameSimilarity(a, b) < 0.6, `${a} != ${b}`);
});

test("one conflict refuses a contract, whatever else agrees", () => {
  const wanted = { ticker: "MTDR", name: mtdr.name, currency: "USD" };
  const ibkr = { ticker: "MTDR", name: "MATADOR RESOURCES CO", currency: "USD", type: "STK" };
  const reasons = (change, figi = MTDR_FIGI) =>
    scoreContract(wanted, { ...ibkr, ...change }, figi).conflicts;
  assert.deepEqual(reasons({}), []);
  assert.deepEqual(reasons({ currency: "MXN" }), ["currency"]);
  assert.deepEqual(reasons({ currency: null }), ["currency_unknown"]);
  assert.deepEqual(reasons({ ticker: "MTD" }), ["ticker"]);
  assert.deepEqual(reasons({ name: "METTLER TOLEDO INTL" }), ["name"]);
  assert.deepEqual(reasons({ name: "MATADOR RESOURCES CO-CDR" }), ["derived_product"]);
  assert.deepEqual(reasons({ type: "WAR" }), ["type"]);
  assert.deepEqual(reasons({}, { ticker: "MTD", name: "METTLER TOLEDO" }), ["figi"]);
  assert.deepEqual(reasons({}, null), ["figi_unavailable"]);
  assert.equal(scoreContract({ ...wanted, hasIsin: true }, ibkr, null).accepted, true);
  assert.equal(figiAgrees({ ticker: "BRK-B", name: "Berkshire Hathaway" }, null), null);
  const brk = { ticker: "BRK/B", name: "BERKSHIRE HATHAWAY INC-CL B" };
  assert.equal(figiAgrees({ ticker: "BRK-B", name: "Berkshire Hathaway Inc" }, brk), true);
});

test("the best contract wins, and a tie is refused", () => {
  const at = (conid, score, accepted = true) => ({ conid, score, accepted, conflicts: [] });
  assert.equal(bestContract([at(1, 80), at(2, 100)]).match.conid, 2);
  assert.equal(bestContract([at(1, 100, false), at(2, 80)]).match.conid, 2);
  assert.equal(bestContract([at(1, 100), at(2, 100)]).reason, "ambiguous");
  assert.equal(bestContract([at(1, 100, false)]).reason, "mismatch");
  assert.equal(bestContract([]).reason, "no_match");
});

test("a US stock without an ISIN resolves when name, ticker, currency and FIGI agree", async () => {
  const { resolve } = resolverFor({ ...mtdrIbkr, figi: MTDR_FIGI });
  const out = await resolve("MTDR.US", { currency: "USD", identity: mtdr });
  assert.equal(out.conid, 101694297);
  assert.equal(out.verified, true);
  assert.equal(out.matchScore, 100);
});

test("a buy is refused, and not put aside as unlisted, when the FIGI cannot be checked", async () => {
  const { resolve } = resolverFor(mtdrIbkr);
  const lot = await readContractLot(
    () => resolve("MTDR.US", { currency: "USD", identity: mtdr }),
    async () => null
  );
  assert.deepEqual(lot, { reason: "ibkr_identity_mismatch", conflicts: ["figi_unavailable"] });
});

test("a ticker another company took over is refused", async () => {
  const { resolve } = resolverFor({
    search: { MTDR: [row(7, "OTHER MINING CORP (NYSE)", "MTDR")] },
    info: { 7: contract("OTHER MINING CORP") },
    figi: MTDR_FIGI,
  });
  const out = await resolve("MTDR.US", { currency: "USD", identity: mtdr });
  assert.equal(out.conid, null);
  assert.deepEqual(out.conflicts, ["name"]);
});

test("a buy re-checks a contract that only its ticker found; a sell keeps the ticker match", async () => {
  const { resolve } = resolverFor(mtdrIbkr);
  assert.equal((await resolve("MTDR.US")).conid, 101694297);
  assert.equal((await resolve("MTDR.US", { identity: mtdr, currency: "USD" })).conid, null);
  assert.equal((await resolve("MTDR.US")).conid, 101694297);
});

test("the ISIN still settles a buy on its own, before any ticker", async () => {
  const isin = "US5764852050";
  const { resolve, asked } = resolverFor({ search: { [isin]: mtdrIbkr.search.MTDR }, info: {} });
  const out = await resolve("MTDR.US", { isin, currency: "USD", identity: { name: "Renamed" } });
  assert.equal(out.conid, 101694297);
  assert.deepEqual(asked, [isin]);
});

test("a share class is found by IBKR's own spelling", async () => {
  const { resolve } = resolverFor({
    search: {
      "BRK-B": [row(1, "DIREXION DAILY BRKB BULL 2X (NASDAQ)", "BRKU")],
      "BRK B": [row(72063691, "BERKSHIRE HATHAWAY INC-CL B (NYSE)", "BRK B")],
    },
    info: { 72063691: contract("BERKSHIRE HATHAWAY INC-CL B") },
    figi: { ticker: "BRK/B", name: "BERKSHIRE HATHAWAY INC-CL B" },
  });
  const identity = { name: "Berkshire Hathaway Inc", figi: "BBG000DWG505" };
  assert.equal((await resolve("BRK-B.US", { currency: "USD", identity })).conid, 72063691);
});

test("the FIGI lookup keeps answers for a day and never keeps a failure", async () => {
  let calls = 0;
  let ok = false;
  const lookup = createFigiLookup({
    now: () => 0,
    fetchImpl: async () => {
      calls += 1;
      return { ok, status: 503, json: async () => [{ data: [MTDR_FIGI] }] };
    },
  });
  assert.equal(await lookup("BBG000JCPGZ1"), null);
  ok = true;
  assert.deepEqual(await lookup("BBG000JCPGZ1"), MTDR_FIGI);
  assert.deepEqual(await lookup("BBG000JCPGZ1"), MTDR_FIGI);
  assert.equal(calls, 2);
  assert.equal(await lookup("not a figi"), null);
  assert.equal(calls, 2);
});
