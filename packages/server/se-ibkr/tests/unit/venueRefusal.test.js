import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  asVenueRefusalError,
  classifyIbkrVenueRefusal,
  redactIbkrMessage,
} from "../../src/index.js";

describe("IBKR venue refusals are named, not generic", () => {
  it("classifies permission, market data and regulation texts", () => {
    assert.equal(
      classifyIbkrVenueRefusal("No trading permissions"),
      "ibkr_no_trading_permission",
    );
    assert.equal(
      classifyIbkrVenueRefusal(
        "You are submitting an order without market data.",
      ),
      "ibkr_no_market_data",
    );
    assert.equal(
      classifyIbkrVenueRefusal({
        message: "halted",
        warningVerdict: {
          reasonCode: "blocked_message_id:o354",
          messageIds: ["o354"],
        },
      }),
      "ibkr_no_market_data",
    );
    assert.equal(
      classifyIbkrVenueRefusal("This product is closing-only for your account"),
      "ibkr_regulatory_reject",
    );
    assert.equal(
      classifyIbkrVenueRefusal("PRIIPs: no KID available for this ETF"),
      "ibkr_regulatory_reject",
    );
  });

  it("leaves other refusals alone", () => {
    assert.equal(
      classifyIbkrVenueRefusal("exceeds the price percentage limit"),
      null,
    );
    assert.equal(classifyIbkrVenueRefusal("Service Unavailable"), null);
    assert.equal(classifyIbkrVenueRefusal(null), null);
    const plain = new Error("gateway 503");
    assert.equal(asVenueRefusalError(plain, "X.US"), plain);
  });

  it("wraps a classified error with IBKR's code and masked account ids", () => {
    const original = Object.assign(
      new Error("No trading permissions on DU1234567"),
      {
        code: "IBKR_WHATIF_REJECTED",
        statusCode: 500,
      },
    );
    const err = asVenueRefusalError(original, "005930.KO");
    assert.equal(err.code, "IBKR_VENUE_REFUSED");
    assert.equal(err.venueReason, "ibkr_no_trading_permission");
    assert.equal(err.ibkrCode, "IBKR_WHATIF_REJECTED");
    assert.equal(err.statusCode, 500);
    assert.equal(err.ibkrMessage, "No trading permissions on [account]");
    assert.equal(redactIbkrMessage("acct U12345678 ok"), "acct [account] ok");
  });
});
