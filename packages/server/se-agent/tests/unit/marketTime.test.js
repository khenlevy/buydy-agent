import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decideCloseGuard } from "../../src/decisions/evaluateEntryDecision.js";
import {
  closeDecision,
  isInPrepPause,
  marketClock,
  marketsBySoonestClose,
  marketsInPrepWindow,
  minutesUntil,
  PREP_WINDOW_MS,
} from "../../src/sessions/marketTime.js";

const OPEN_US = new Date("2026-11-18T20:00:00.000Z");
const BEFORE_AU = new Date("2026-11-18T21:22:00.000Z");
const AU_PREP = new Date("2026-11-18T22:10:00.000Z");

describe("market time", () => {
  it("reports an open US name and minutes until the close", () => {
    const clock = marketClock("AAPL.US", OPEN_US);
    assert.equal(clock.isOpen, true);
    assert.equal(clock.isClosed, false);
    assert.ok(clock.minutesToClose > 50 && clock.minutesToClose < 70);
    assert.equal(clock.minutesToOpen, 0);
  });

  it("reports Australia closed before the open, then inside the prep window", () => {
    const early = marketClock("BHP.AU", BEFORE_AU);
    assert.equal(early.isOpen, false);
    assert.equal(early.isClosed, true);
    assert.equal(early.minutesToClose, 0);
    assert.ok(early.minutesToOpen > PREP_WINDOW_MS / 60000);
    assert.equal(
      marketsInPrepWindow(BEFORE_AU).some((row) => row.exchange === "AU"),
      false,
    );

    const prep = marketClock("BHP.AU", AU_PREP);
    assert.equal(prep.isClosed, true);
    assert.ok(prep.minutesToOpen > 0 && prep.minutesToOpen <= 60);
    assert.equal(
      marketsInPrepWindow(AU_PREP).some((row) => row.exchange === "AU"),
      true,
    );
  });

  it("orders open markets by soonest close and marks the pause around the open", () => {
    const open = marketsBySoonestClose(OPEN_US);
    assert.ok(open.length > 1);
    for (let i = 1; i < open.length; i += 1) {
      assert.ok(open[i - 1].closesAt <= open[i].closesAt);
    }
    const opensAt = new Date(AU_PREP.getTime() + 4 * 60 * 1000);
    assert.equal(isInPrepPause({ opensAt }, AU_PREP), true);
    assert.equal(isInPrepPause({ opensAt: new Date(AU_PREP.getTime() + 30 * 60 * 1000) }, AU_PREP), false);
    assert.equal(minutesUntil(new Date(OPEN_US.getTime() + 60_000), OPEN_US), 1);
    assert.equal(closeDecision("AAPL.US", OPEN_US, 10).action, decideCloseGuard(marketClock("AAPL.US", OPEN_US).minutesToClose, 10).action);
    assert.equal(decideCloseGuard(null, 10).action, "proceed");
  });
});
