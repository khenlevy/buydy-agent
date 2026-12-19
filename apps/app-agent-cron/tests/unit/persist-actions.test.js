import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractActionsFromToolCalls,
  extractDecisionsFromToolCalls,
} from "../../src/persistTraderCycle.js";

describe("extractActionsFromToolCalls", () => {
  it("maps preview and place traces without storing raw payloads", () => {
    const { actions, recommendations, orders } = extractActionsFromToolCalls([
      {
        name: "preview_limit_order",
        ok: true,
        arguments: {
          buydySymbol: "TEL.OL",
          side: "BUY",
          quantity: 10,
          limitPrice: 12.5,
          thesis: "DCF HIGH",
        },
      },
      {
        name: "place_limit_order",
        ok: true,
        arguments: {
          buydySymbol: "TEL.OL",
          side: "BUY",
          quantity: 10,
          limitPrice: 12.5,
          thesis: "DCF HIGH",
        },
      },
      { name: "screen_stocks_heatmap", ok: true, arguments: { viewId: "top-triage-6m" } },
    ]);
    assert.equal(recommendations.length, 1);
    assert.equal(orders.length, 1);
    assert.deepEqual(
      actions.map((a) => a.type),
      ["preview", "place"]
    );
    assert.equal(recommendations[0].payload.status, "previewed");
    assert.equal(orders[0].payload.status, "submitted");
  });

  it("extracts compact decision rows from assess, preview, and skip intent", () => {
    const decisions = extractDecisionsFromToolCalls(
      [
        {
          name: "assess_trade_decision",
          ok: true,
          arguments: { buydySymbol: "TEL.OL", side: "BUY", quantity: 10, limitPrice: 12.5 },
          resultSummary: { ok: false, reasons: ["filing_event_window"], notionalUsd: 125 },
        },
        {
          name: "record_order_intent",
          ok: true,
          arguments: {
            type: "skip",
            buydySymbol: "TEL.OL",
            oneLiner: "filing_event_window from assess",
          },
        },
        {
          name: "preview_limit_order",
          ok: true,
          arguments: { buydySymbol: "NOKIA.HE", side: "BUY", quantity: 5, limitPrice: 4 },
        },
      ],
      { playbookId: "continuous-paper-loop", viewId: "top-triage-6m" }
    );
    assert.equal(decisions[0].payload.action, "skip");
    assert.deepEqual(decisions[0].payload.reasonCodes, ["filing_event_window"]);
    assert.equal(decisions[1].payload.action, "skip");
    assert.deepEqual(decisions[1].payload.reasonCodes, []);
    assert.equal(decisions[1].payload.note.includes("filing_event_window"), true);
    assert.equal(decisions[2].payload.action, "preview");
    assert.equal(decisions[2].payload.playbookId, "continuous-paper-loop");
  });
});
