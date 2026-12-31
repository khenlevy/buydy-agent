import assert from "node:assert/strict";
import test from "node:test";
import { idleBuyReason } from "../../src/agentLoop/openMarketSettle.js";

const NOW = new Date("2026-12-31T05:20:00Z"); // Shanghai trades, the US is closed.
const seat = (symbol) => ({ symbol });

test("an idle buy check says which gate held the open seats", () => {
  assert.equal(idleBuyReason({ unconfirmed: [seat("601633.SHG")] }, NOW), "no_confirmed_seat");
  assert.equal(
    idleBuyReason({ belowZone: [seat("601633.SHG")], unconfirmed: [seat("3918.HK")] }, NOW),
    "below_buy_zone"
  );
  assert.equal(idleBuyReason({ unconfirmed: [seat("PBF.US")] }, NOW), "no_open_market");
});
