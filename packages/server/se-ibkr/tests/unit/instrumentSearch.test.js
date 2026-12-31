import { test } from "node:test";
import assert from "node:assert/strict";
import { createInstrumentResolver } from "../../src/instruments/createInstrumentResolver.js";
import { pickSecdefCandidate } from "../../src/instruments/searchRows.js";
import { readContractLot } from "../../src/adapter/contractLot.js";

// Rows read live from the gateway on 2026-12-17.
const row = (conid, companyHeader, symbol) => ({
  conid: String(conid),
  companyHeader,
  companyName: null,
  symbol,
  description: null,
  sections: [],
  secType: "STK",
});
const APERAM = row(82850985, "APERAM (AEB)", "APAM");
const TF1 = row(29612201, "TELEVISION FRANCAISE (T.F.1) (SBF)", "TFI");

function resolverFor({ search = {}, info = {}, conidToSymbol } = {}) {
  const pins = new Map();
  const resolve = createInstrumentResolver({
    requestIbkr: async (path) => {
      const term = /symbol=([^&]+)/.exec(path)?.[1];
      if (term) return search[decodeURIComponent(term)] || { error: "No contracts found" };
      return info[/contract\/(\d+)\/info/.exec(path)[1]];
    },
    rememberConidSymbol: (conid, symbol) => pins.set(conid, symbol),
    conidToSymbol,
  });
  return { resolve, pins };
}

test("a ticker search never takes another company on the same exchange", async () => {
  const { resolve, pins } = resolverFor({
    search: {
      BOY: [row(1, "BODYCOTE PLC (LSE)", "BOY"), row(2, "BOYD GROUP SERVICES INC (FWB)", "3YT")],
      OMV: [row(3, "OMV PETROM SA (FWB)", "XNE")],
    },
  });
  assert.equal((await resolve("BOY.XETRA")).status, "unresolved");
  assert.equal((await resolve("OMV.F")).status, "unresolved");
  assert.equal(pins.size, 0);
});

test("Energy Transfer resolves on its Texas listing, not to Eaton", async () => {
  const { resolve } = resolverFor({
    search: {
      ET: [
        row(11, "ENERGY TRANSFER LP (TXSE)", "ET"),
        row(12, "EVERTZ TECHNOLOGIES LTD (TSE)", "ET"),
        row(13, "EATON CORP PLC (NYSE)", "ETN"),
      ],
    },
  });
  assert.equal((await resolve("ET.US")).conid, 11);
});

test("an exchange name inside a company name is not a venue", () => {
  assert.equal(pickSecdefCandidate([row(5, "IBM CORP (NYSE)", "IBM")], "MC"), null);
  assert.equal(pickSecdefCandidate([row(6, "BP PLC (FWB2)", "BPE5")], "XETRA").conid, "6");
});

test("an ISIN match also counts where its contract trades, in the same currency", async () => {
  const search = { LU0569974404: [APERAM] };
  const info = { 82850985: { currency: "EUR", valid_exchanges: "SMART,FWB,AEB,BM,SWB" } };
  const isin = "LU0569974404";
  const { resolve } = resolverFor({ search, info });
  assert.equal((await resolve("APAM.MC", { isin, currency: "EUR" })).conid, 82850985);
  const inFrancs = resolverFor({ search, info });
  assert.equal((await inFrancs.resolve("APAM.SW", { isin, currency: "CHF" })).status, "unresolved");
});

test("a known ISIN that does not trade there stops the search before the ticker", async () => {
  const { resolve } = resolverFor({
    search: {
      PTJMT0AE0001: [row(21, "JERONIMO MARTINS (BVL)", "JMT")],
      JEM: [row(22, "ANOTHER COMPANY (FWB)", "JEM")],
    },
    info: { 21: { currency: "EUR", valid_exchanges: "SMART,BVL,SWB" } },
  });
  const out = await resolve("JEM.F", { isin: "PTJMT0AE0001", currency: "EUR" });
  assert.equal(out.status, "unresolved");
});

test("a second listing never renames the contract of a holding", async () => {
  const conidToSymbol = new Map([[29612201, "TFI.PA"]]);
  const { resolve, pins } = resolverFor({
    search: { FR0000054900: [TF1] },
    info: { 29612201: { currency: "EUR", valid_exchanges: "SMART,FWB,SBF" } },
    conidToSymbol,
  });
  const extras = { isin: "FR0000054900", currency: "EUR" };
  assert.equal((await resolve("FSE.F", extras)).pinnedTo, "TFI.PA");
  assert.equal(pins.size, 0);
  assert.deepEqual(
    await readContractLot(
      () => resolve("FSE.F", extras),
      async () => null
    ),
    { reason: "ibkr_contract_pinned_elsewhere" }
  );
  assert.equal((await resolve("TFI.PA", extras)).conid, 29612201);
});

test("a wrong old pin does not keep the real owner out", async () => {
  const { resolve, pins } = resolverFor({
    search: { ETN: [row(13, "EATON CORP PLC (NYSE)", "ETN")] },
    conidToSymbol: new Map([[13, "ET.US"]]),
  });
  assert.equal((await resolve("ETN.US")).conid, 13);
  assert.equal(pins.get(13), "ETN.US");
});

test("a contract found by ticker alone is checked again when the ISIN is known", async () => {
  const { resolve } = resolverFor({
    search: {
      BYG: [row(31, "ANOTHER COMPANY (FWB)", "BYG")],
      FR0000120503: [row(32, "BOUYGUES SA (SBF)", "EN")],
    },
    info: { 32: { currency: "EUR", valid_exchanges: "SMART,FWB,SBF" } },
  });
  assert.equal((await resolve("BYG.F")).conid, 31);
  const isin = "FR0000120503";
  assert.equal((await resolve("BYG.F", { isin, currency: "EUR" })).conid, 32);
  assert.equal((await resolve("BYG.F")).conid, 32);
});
