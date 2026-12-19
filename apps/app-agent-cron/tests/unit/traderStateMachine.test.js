import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertTransition,
  buyCheckEdges,
  consultBuy,
  createTraderTrace,
  emitStateMachine,
  reasonsFromBuySource,
} from "../../src/traderStateMachine.js";
import { buyRefusedForClose, readAllowed, sessionAlive } from "../../src/traderGuards.js";

describe("trader state machine", () => {
  it("derives buy edges from the buy function source", () => {
    const source = fs.readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../../../packages/server/se-agent/src/decisions/openMarketBuy.js",
      ),
      "utf8",
    );
    const reasons = reasonsFromBuySource(source);
    assert.ok(reasons.includes("no_stored_price"));
    assert.ok(reasons.includes("market_closed"));
    const edges = buyCheckEdges(reasons);
    assert.equal(edges.no_stored_price, "next_symbol");
    assert.equal(edges.market_closed, "next_symbol");
    assert.equal(edges.placement_disabled, "halted");
    assert.equal(edges.placed, "placed");
    assert.match(emitStateMachine(), /buy_check \+ no_stored_price -> next_symbol/);
  });

  it("rejects an illegal transition", () => {
    assert.throws(() => assertTransition("placed", "session_ready"), /illegal trader transition/);
  });

  it("accepts the close-guard and buy edges", () => {
    assert.equal(assertTransition("close_guard", "proceed"), "buy_check");
    assert.equal(assertTransition("close_guard", "skip_read"), "next_symbol");
    assert.equal(assertTransition("close_guard", "closed"), "next_symbol");
    assert.equal(consultBuy({ placed: false, reason: "risk_gate" }), "next_symbol");
    assert.equal(
      consultBuy({ placed: false, reason: "market_closed", closeGuard: { action: "closed" } }),
      "next_symbol",
    );
    assert.equal(consultBuy({ placed: true, reason: "placed" }), "placed");
  });

  it("guards are pure", () => {
    assert.equal(sessionAlive({ readyForBot: true, tickleStatus: 200, competing: false }), true);
    assert.equal(sessionAlive({ readyForBot: true, tickleStatus: 401 }), false);
    assert.equal(readAllowed(30, 10), true);
    assert.equal(readAllowed(10, 10), true);
    assert.equal(readAllowed(9, 10), false);
    assert.equal(buyRefusedForClose(0, 10), true);
    assert.equal(buyRefusedForClose(9, 10), false);
  });

  it("keeps a read-only ring of the last transitions", () => {
    const trace = createTraderTrace(2);
    trace.apply("session_ready");
    trace.apply("prep");
    const snap = trace.snapshot();
    assert.equal(snap.state, "prep");
    assert.equal(snap.recent.length, 2);
    snap.recent.pop();
    assert.equal(trace.snapshot().recent.length, 2);
  });
});
