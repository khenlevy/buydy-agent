import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseTraderDecision,
  TRADER_TURN_SCHEMA,
  TRADER_TURN_SCHEMA_NO_OPEN_CASE,
  traderResponseFormat,
} from "../../src/research/traderDecision.js";
import { TRADER_GATE_PROMPT } from "../../src/systemPrompt.js";

describe("trader decision", () => {
  it("maps CLOSE_QUALIFIED to QUALIFIED only with a numeric plan", () => {
    const decision = parseTraderDecision(
      '{"catalystAndFilingCheck":"no filing trap","cashAndBalanceSheetCheck":"buy bar passes","duelAndJournalCheck":"net 1","tradePlan":{"stopPrice":92,"targetPrice":128,"thesisTag":"atr-clamp"},"decision":"CLOSE_QUALIFIED"}'
    );
    assert.equal(decision.ok, true);
    assert.equal(decision.outcome, "QUALIFIED");
    assert.equal(decision.tradePlan.stopPrice, 92);

    const noPlan = parseTraderDecision(
      '{"catalystAndFilingCheck":"no filing trap","cashAndBalanceSheetCheck":"buy bar passes","duelAndJournalCheck":"net 1","decision":"CLOSE_QUALIFIED"}'
    );
    assert.equal(noPlan.ok, true, "code computes the stop and target");
    assert.equal(noPlan.outcome, "QUALIFIED");
    assert.equal(noPlan.tradePlan, null);
  });

  it("rejects an over-long summary", () => {
    const decision = parseTraderDecision(
      JSON.stringify({
        catalystAndFilingCheck: "x".repeat(161),
        cashAndBalanceSheetCheck: "thin book",
        duelAndJournalCheck: "withheld",
        decision: "CLOSE_REJECTED",
      })
    );
    assert.equal(decision.ok, false);
    assert.equal(decision.error, "too_long");
  });

  it("leaves CALL_TOOL without a close outcome", () => {
    const decision = parseTraderDecision(
      '{"gate_verification":"still open","filing_and_debt_risk":"filings unread","duel_verdict":"withheld","action":"CALL_TOOL"}'
    );
    assert.equal(decision.ok, true);
    assert.equal(decision.outcome, null);
  });

  it("strips need on a qualified close and keeps it on a deferred close", () => {
    const qualified = parseTraderDecision(
      JSON.stringify({
        catalystAndFilingCheck: "no filing trap",
        cashAndBalanceSheetCheck: "buy bar passes",
        duelAndJournalCheck: "net 1",
        tradePlan: { stopPrice: 92, targetPrice: 128, thesisTag: "atr-clamp" },
        decision: "CLOSE_QUALIFIED",
        need: { fact: "cash conversion is absent", topic: "cash_conversion" },
      })
    );
    assert.equal(qualified.ok, true);
    assert.equal(qualified.need, null);

    const deferred = parseTraderDecision(
      JSON.stringify({
        catalystAndFilingCheck: "no filing trap",
        cashAndBalanceSheetCheck: "cash thin",
        duelAndJournalCheck: "even",
        decision: "CLOSE_DEFERRED",
        need: { fact: "cash conversion is absent", topic: "missing company cash data" },
      })
    );
    assert.equal(deferred.ok, true);
    assert.equal(deferred.need.fact, "cash conversion is absent");
    assert.equal(deferred.need.topic, "cash");
    assert.equal(TRADER_TURN_SCHEMA.properties.need, undefined);
  });

  it("uses a no-open-case schema without CLOSE_DEFERRED or CLOSE_REJECTED", () => {
    const schema = traderResponseFormat(true, "");
    const actions = schema.properties.action.enum;
    assert.equal(actions.includes("CALL_TOOL"), true);
    assert.equal(actions.includes("CLOSE_QUALIFIED"), true);
    assert.equal(actions.includes("CLOSE_DEFERRED"), false);
    assert.equal(actions.includes("CLOSE_REJECTED"), false);
    assert.deepEqual(
      TRADER_TURN_SCHEMA_NO_OPEN_CASE.properties.action.enum,
      schema.properties.action.enum
    );
  });

  it("keeps full trader actions on an in-case research step", () => {
    const schema = traderResponseFormat(true, "deep_dive");
    const actions = schema.properties.action.enum;
    assert.equal(actions.includes("CLOSE_DEFERRED"), true);
    assert.equal(actions.includes("CLOSE_REJECTED"), true);
  });
});

describe("close shape placeholders", () => {
  it("reads a field still holding the prompt's <...> shape as missing", () => {
    const copied = parseTraderDecision(
      JSON.stringify({
        catalystAndFilingCheck: "<the drop and the filings for this name>",
        cashAndBalanceSheetCheck: "cash ROE 18%, CFO/NI 1.4x pass",
        duelAndJournalCheck: "no duel block",
        decision: "CLOSE_REJECTED",
      })
    );
    assert.deepEqual(copied, { ok: false, error: "missing_field" });
  });

  it("keeps the trader prompt free of a worked close that carries a decision", () => {
    assert.equal(
      /"decision":"CLOSE_(QUALIFIED|REJECTED|DEFERRED)"/.test(TRADER_GATE_PROMPT),
      false
    );
    assert.match(TRADER_GATE_PROMPT, /-> CLOSE_QUALIFIED\. An UNREADABLE filing is not a trap/);
  });
});
