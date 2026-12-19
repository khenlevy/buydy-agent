import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  VENUE_COOLDOWN_MS,
  activeVenueCooldown,
  recordVenueRefusal,
  symbolExchange,
  venueCooldownExchanges,
} from "../../src/decisions/venueCooldown.js";
import { buyRefusalRecord } from "../../src/decisions/buyDecisionInputs.js";
import { isBrokerBuyRefusal } from "../../src/decisions/openMarket/buyOrder.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "venue-cooldown-"));
const T0 = new Date("2026-12-10T14:00:00Z");
const later = (ms) => new Date(T0.getTime() + ms);

describe("an IBKR venue refusal cools the whole exchange down for a day", () => {
  it("reads the exchange from the Buydy symbol", () => {
    assert.equal(symbolExchange("005930.ko"), "KO");
    assert.equal(symbolExchange("BRK.B.US"), "US");
    assert.equal(symbolExchange("NODOT"), null);
  });

  it("blocks every symbol on that exchange until the cooldown ends", () => {
    const dir = tmp();
    const entry = recordVenueRefusal({
      symbol: "005930.KO",
      venueReason: "ibkr_no_trading_permission",
      ibkrMessage: "No trading permissions",
      now: T0,
      dir,
    });
    assert.equal(entry.cooldownUntil, later(VENUE_COOLDOWN_MS).toISOString());
    assert.equal(entry.repeatAfterCooldown, false);
    assert.equal(
      activeVenueCooldown("000660.KO", later(60_000), { dir }).reason,
      "ibkr_no_trading_permission"
    );
    assert.equal(activeVenueCooldown("AAPL.US", later(60_000), { dir }), null);
    assert.deepEqual([...venueCooldownExchanges(later(60_000), { dir }).keys()], ["KO"]);
    assert.equal(activeVenueCooldown("000660.KO", later(VENUE_COOLDOWN_MS + 1), { dir }), null);
  });

  it("a refusal after the cooldown ran out is marked as a repeat (heal scan: critical)", () => {
    const dir = tmp();
    recordVenueRefusal({ symbol: "BHP.AU", venueReason: "ibkr_no_market_data", now: T0, dir });
    const again = recordVenueRefusal({
      symbol: "CBA.AU",
      venueReason: "ibkr_no_market_data",
      now: later(VENUE_COOLDOWN_MS + 3_600_000),
      dir,
    });
    assert.equal(again.refusals, 2);
    assert.equal(again.cooldownsServed, 1);
    assert.equal(again.repeatAfterCooldown, true);
    assert.equal(again.firstRefusedAt, T0.toISOString());
  });

  it("the buy refusal row carries the venue reason, exchange and IBKR text", () => {
    assert.equal(isBrokerBuyRefusal({ code: "IBKR_VENUE_REFUSED" }), true);
    assert.equal(isBrokerBuyRefusal({ code: "IBKR_ORDER_REJECTED" }), true);
    const row = buyRefusalRecord({
      symbol: "005930.KO",
      reason: "ibkr_venue_refused",
      reasons: ["ibkr_venue_refused", "ibkr_no_trading_permission"],
      venueReason: "ibkr_no_trading_permission",
      exchange: "KO",
      ibkrMessage: "No trading permissions",
    });
    assert.equal(row.venueReason, "ibkr_no_trading_permission");
    assert.equal(row.exchange, "KO");
    assert.deepEqual(row.reasonCodes, ["ibkr_venue_refused", "ibkr_no_trading_permission"]);
  });
});
