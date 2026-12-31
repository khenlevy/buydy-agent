import assert from "node:assert/strict";
import { test } from "node:test";
import { readContractLot } from "../../src/adapter/contractLot.js";
import { createInstrumentResolver } from "../../src/instruments/createInstrumentResolver.js";
import { parseIbkrConid } from "../../src/instruments/searchRows.js";
import { mapIbkrContractToBuydySymbol } from "../../src/config.js";
import { resolveContractLotRules } from "../../src/safety/contractLots.js";
import { isSingleLegVenue } from "../../src/safety/singleLegVenues.js";

const resolve = async () => ({ conid: 123 });
const failed = async () => {
  throw new Error("gateway unavailable");
};
const unexpectedRulesRequest = async () => assert.fail("no contract to request rules for");

test("distinguishes no IBKR match from a contract search error", async () => {
  let rulesRequested = false;
  const fetchRules = async () => {
    rulesRequested = true;
    return unexpectedRulesRequest();
  };
  assert.deepEqual(await readContractLot(async () => ({ conid: null }), fetchRules), {
    reason: "ibkr_contract_no_match",
  });
  assert.deepEqual(await readContractLot(failed, fetchRules), {
    reason: "ibkr_contract_lookup_error",
  });
  assert.equal(rulesRequested, false);
});

test("refuses failed, missing or invalid rules instead of guessing one share", async () => {
  const expected = { reason: "ibkr_lot_rules_unavailable" };
  assert.deepEqual(await readContractLot(resolve, failed), expected);
  for (const info of [null, {}, { rules: {} }]) {
    assert.deepEqual(await readContractLot(resolve, async () => info), expected);
  }
  for (const sizeIncrement of [0, -1, "", true, "NaN", Infinity, 0.1]) {
    assert.deepEqual(
      await readContractLot(resolve, async () => ({ rules: { sizeIncrement } })),
      expected
    );
  }
});

test("uses the buy rules' explicit increment and minimum", async () => {
  const lot = await readContractLot(resolve, async (conid, isBuy) => {
    assert.equal(conid, 123);
    assert.equal(isBuy, true);
    return { rules: { sizeIncrement: "100", sizeMin: 200 } };
  });
  assert.deepEqual(lot, { lotSize: 100, minSize: 200, conid: 123, source: "ibkr_contract_rules" });
});

test("allows whole-share odd lots when IBKR SMART rules support sub-lot limit orders", () => {
  // Sampled from live IBKR Gateway info-and-rules for ALHC.US and SNY.TO
  assert.deepEqual(
    resolveContractLotRules({
      sizeIncrement: 100,
      defaultSize: 100,
      fraqInt: 4,
      fraqTypes: ["limit", "market", "stop", "stop_limit"],
    }),
    { lotSize: 1, minSize: 1 }
  );
  // Sampled from live IBKR Gateway info-and-rules for 1618.HK (SEHK) and 601633.SHG (SEHKNTL)
  assert.deepEqual(
    resolveContractLotRules({
      sizeIncrement: 1000,
      defaultSize: 1000,
      fraqInt: 0,
      fraqTypes: [],
    }),
    { lotSize: 1000, minSize: 1000 }
  );
  assert.deepEqual(
    resolveContractLotRules({
      sizeIncrement: 100,
      defaultSize: 100,
      fraqInt: 0,
      fraqTypes: [],
    }),
    { lotSize: 100, minSize: 100 }
  );
});

test("treats IBKR No contracts found object payload as unresolved, not a lookup error", async () => {
  const resolver = createInstrumentResolver({
    requestIbkr: async () => ({ error: "No contracts found" }),
    rememberConidSymbol: () => {},
  });
  const out = await resolver("WUNI34.SA");
  assert.equal(out.status, "unresolved");
  assert.equal(out.conid, null);

  const lot = await readContractLot(() => resolver("WUNI34.SA"), unexpectedRulesRequest);
  assert.deepEqual(lot, { reason: "ibkr_contract_no_match" });
});

test("resolves Euronext Brussels (.BR) when IBKR labels the venue ENEXT.BE", async () => {
  // Sampled live from IBKR Gateway /v1/api/iserver/secdef/search for PROX (Proximus).
  const resolver = createInstrumentResolver({
    requestIbkr: async () => [
      {
        conid: "28110174",
        companyHeader: "PROXIMUS (ENEXT.BE)",
        companyName: null,
        symbol: "PROX",
        sections: [],
        secType: "STK",
      },
    ],
    rememberConidSymbol: () => {},
  });
  const out = await resolver("PROX.BR");
  assert.equal(out.status, "resolved");
  assert.equal(out.conid, 28110174);
  assert.equal(
    mapIbkrContractToBuydySymbol({ ticker: "PROX", listingExchange: "ENEXT.BE", currency: "EUR" }),
    "PROX.BR"
  );
  assert.equal(
    isSingleLegVenue({ contractCurrency: "EUR", contractExchange: "ENEXT.BE", suffix: "BR" }),
    true
  );
});

test("resolves Taipei Exchange (.TWO) TPEX contracts across GET and @TPEX ISIN secdef payloads", async () => {
  // Sampled live from IBKR Gateway /v1/api/iserver/secdef/search for 5289.TWO (TW0005289003) and 6121.TWO (TW0006121007)
  const resolverGet = createInstrumentResolver({
    requestIbkr: async () => [
      {
        conid: "799352416",
        companyHeader: "INNODISK CORP (TPEX)",
        companyName: null,
        symbol: "5289",
        description: null,
        sections: [],
        secType: "STK",
      },
    ],
    rememberConidSymbol: () => {},
  });
  const outGet = await resolverGet("5289.TWO", { isin: "TW0005289003" });
  assert.equal(outGet.status, "resolved");
  assert.equal(outGet.conid, 799352416);

  const remembered = new Map();
  const resolverAtVenue = createInstrumentResolver({
    requestIbkr: async () => [
      {
        conid: "799354345@TPEX",
        companyName: "6121 STK@TPEX",
        companyHeader: "6121 STK@TPEX ",
        symbol: "STK",
        description: null,
        sections: [{ secType: "STK" }],
      },
    ],
    rememberConidSymbol: (conid, sym) => remembered.set(conid, sym),
  });
  const outAtVenue = await resolverAtVenue("6121.TWO", { isin: "TW0006121007" });
  assert.equal(outAtVenue.status, "resolved");
  assert.equal(outAtVenue.conid, 799354345);
  assert.equal(remembered.get(799354345), "6121.TWO");

  assert.equal(parseIbkrConid("799352416@TPEX"), 799352416);
  assert.equal(parseIbkrConid("not-a-conid@TPEX"), null);
  assert.equal(
    mapIbkrContractToBuydySymbol({ ticker: "5289", listingExchange: "TPEX", currency: "TWD" }),
    "5289.TWO"
  );
  assert.equal(
    isSingleLegVenue({ contractCurrency: "TWD", contractExchange: "TPEX", suffix: "TWO" }),
    true
  );
});

