import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exchangeRotation } from "../../src/sessions/exchangeSessions.js";

describe("exchange rotation", () => {
  it("names India as open during the NSE cash session and keeps a region on the neighbors", () => {
    const rotation = exchangeRotation(new Date("2026-11-03T05:00:00.000Z"));
    const india = rotation.open.find((row) => row.exchange === "NSE");
    assert.ok(india);
    assert.equal(india.region, "India");
    assert.ok(india.closesAt > new Date("2026-11-03T05:00:00.000Z"));
    assert.ok(rotation.previous);
    assert.ok(rotation.previous.region);
    assert.ok(rotation.previous.closedAt <= new Date("2026-11-03T05:00:00.000Z"));
    assert.ok(rotation.next);
    assert.equal(rotation.next.isOpen, false);
    assert.ok(rotation.next.opensAt > new Date("2026-11-03T05:00:00.000Z"));
    assert.ok(rotation.next.region);
  });

  it("does not list the NSE as open in the Texas afternoon", () => {
    const rotation = exchangeRotation(new Date("2026-11-03T22:10:00.000Z"));
    assert.equal(
      rotation.open.some((row) => row.exchange === "NSE"),
      false
    );
  });
});
