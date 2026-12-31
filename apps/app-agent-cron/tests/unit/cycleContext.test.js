import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildLiveSessionHeader,
  formatSeatNames,
  refreshPromptSessionHeader,
  TRADER_PLAYBOOK_PREFIX,
} from "@buydy/se-agent";
import {
  assembleControlTail,
  assembleMemoryPrefix,
  buildCycleContext,
  promptBook,
} from "../../src/cycleContext.js";

const AT = new Date("2026-11-18T22:00:00.000Z");

describe("cycle context", () => {
  it("orders policy, case, comparison, book and clock, then control", () => {
    const { header, text } = buildCycleContext({
      at: AT,
      policyBlock: "POLICY",
      caseReceipt: "CASE",
      comparison: "COMPARE",
      bookBlock: "BOOK",
      controlTail: "CTRL",
      haltNote: "HALT",
    });
    assert.equal(header, buildLiveSessionHeader(AT));
    assert.equal(
      text,
      `${TRADER_PLAYBOOK_PREFIX}\n\nPOLICY\n\nCASE\n\nCOMPARE\n\nBOOK\n\n${header}\n\nHALT\n\nCTRL`
    );
    assert.equal(refreshPromptSessionHeader(text, AT), text);
    assert.ok(text.indexOf("POLICY") < text.indexOf("CASE"));
    assert.ok(text.indexOf("CASE") < text.indexOf("COMPARE"));
    assert.ok(text.indexOf("COMPARE") < text.indexOf(header));
    assert.ok(text.indexOf(header) < text.indexOf("CTRL"));
  });

  it("omits the comparison block until the cycle passes one", () => {
    const { text, header } = buildCycleContext({
      at: AT,
      policyBlock: "POLICY",
      caseReceipt: "CASE",
      comparison: "",
      bookBlock: "BOOK",
      controlTail: "CTRL",
    });
    assert.equal(text.includes("COMPARE"), false);
    assert.ok(text.indexOf("CASE") < text.indexOf(header));
  });

  it("refreshes the clock when it is not at the start of the prompt", () => {
    const early = buildLiveSessionHeader(new Date("2026-11-18T21:00:00.000Z"));
    const text = `PLAY\n\nCASE\n\n${early}`;
    const refreshed = refreshPromptSessionHeader(text, AT);
    assert.equal(refreshed, `PLAY\n\nCASE\n\n${buildLiveSessionHeader(AT)}`);
  });

  it("writes the expired-screen sentence once in the control tail", () => {
    const text = assembleControlTail({
      screenExpired: true,
      compact: '{"investigating":null,"note":"The open case stays open."}',
    });
    assert.match(text, /The previous screen expired\. Screen an open market again\./);
    assert.equal(text.includes("Do not rerun a screen named in trail."), false);
    assert.equal(text.includes("Investigating:"), false);
    assert.equal(text.includes("CONTINUE:"), false);
    assert.match(text, /The open case stays open\./);
  });

  it("keeps seats with policy and the book in its own block", () => {
    const policy = assembleMemoryPrefix({
      policyBlock: "POLICY",
      seatsBlock: formatSeatNames([{ symbol: "AAA.US" }, { symbol: "BBB.US" }]),
    });
    assert.equal(
      policy,
      "POLICY\n\nSEATS (names only — compare scores only at close): AAA.US, BBB.US.\n\n"
    );
    assert.equal(policy.includes("BUDGET"), false);
  });

  it("shows the budget and the memory the same book", () => {
    const stored = promptBook({
      liveLoaded: false,
      held: [{ symbol: "BFL.AU", qty: 498 }],
      memoryOrders: [{ symbol: "HAL.AS", side: "BUY", qty: 1 }],
    });
    assert.deepEqual(stored.positions, [{ symbol: "BFL.AU", qty: 498 }]);
    assert.deepEqual(stored.openOrders, [{ symbol: "HAL.AS", side: "BUY", qty: 1 }]);

    const live = promptBook({
      liveLoaded: true,
      held: [{ symbol: "HAL.AS", qty: 265 }],
      orders: [
        { symbol: "MTS.AU", side: "BUY", quantity: 10, limitPrice: 4.5, status: "PreSubmitted" },
      ],
    });
    assert.deepEqual(live.positions, [{ symbol: "HAL.AS", qty: 265 }]);
    assert.deepEqual(live.openOrders, [
      { symbol: "MTS.AU", side: "BUY", qty: 10, limit: 4.5, status: "PreSubmitted" },
    ]);
  });
});

it("a prepared batch starts only on a name the agent may research now", async () => {
  const { openPreparedEntries, firstPreparedSymbol } = await import("../../src/cycleContext.js");
  const entries = [
    { exchange: "BR", opensAt: "2026-12-31T08:00:00.000Z", symbols: ["PROX.BR", "SOLB.BR"] },
    { exchange: "US", opensAt: "2026-12-31T14:30:00.000Z", symbols: ["CVS.US", "CI.US"] },
  ];
  const first = (iso) =>
    firstPreparedSymbol(openPreparedEntries(entries, ["prox.br", "cvs.us"], new Date(iso)));
  // Tel Aviv is trading and New York is not: the gate would refuse a US name.
  assert.equal(first("2026-12-31T13:31:49Z"), null);
  assert.equal(first("2026-12-31T14:35:00Z"), "CI.US");
  assert.deepEqual(entries[1].symbols, ["CVS.US", "CI.US"]);
  // No stock market open on a Saturday: the coming open is prepared.
  const monday = [{ exchange: "US", opensAt: "2027-01-04T14:30:00.000Z", symbols: ["CI.US"] }];
  const saturday = new Date("2027-01-02T12:00:00Z");
  assert.equal(firstPreparedSymbol(openPreparedEntries(monday, [], saturday)), "CI.US");
});
