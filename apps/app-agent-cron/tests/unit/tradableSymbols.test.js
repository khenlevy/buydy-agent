import assert from "node:assert/strict";
import test from "node:test";
import { tradableSymbolCheck } from "../../src/cycle/tradableSymbols.js";

test("IBKR trades mapped exchanges only; another broker is not held back", () => {
  const canTrade = tradableSymbolCheck("ibkr-live");
  for (const symbol of ["CTSH.US", "BJ6.F", "5522.TW", "0728.HK"])
    assert.equal(canTrade(symbol), true);
  for (const symbol of ["WMT.BA", "BCP.BK", "AEGN.AT", "4006.KLSE"])
    assert.equal(canTrade(symbol), false);
  assert.equal(tradableSymbolCheck("paper-local"), undefined);
});
