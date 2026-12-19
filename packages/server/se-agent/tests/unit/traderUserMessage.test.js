import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUYDY_AGENT_SYSTEM_PROMPT, TRADER_GATE_PROMPT } from "../../src/systemPrompt.js";
import { assembleTraderUserMessage } from "../../src/research/traderUserMessage.js";
import { traderResponseFormat } from "../../src/research/traderDecision.js";

describe("trader user message", () => {
  it("keeps the same prefix when only the clock and memory change", () => {
    const shared = {
      policyBlock: "POLICY avoid BAD.US",
      caseBaseline: "ACTIVE CASE: AAA.US\nDCF_CHECK: PASS",
    };
    const first = assembleTraderUserMessage({
      ...shared,
      bookAndClock: "BOOK\nclock A",
      workingMemory: '{"next_question":"filings"}',
    });
    const second = assembleTraderUserMessage({
      ...shared,
      bookAndClock: "BOOK\nclock B",
      workingMemory: '{"next_question":"peer"}',
    });
    assert.equal(first.prefix, second.prefix);
    assert.ok(first.text.startsWith(first.prefix));
    assert.equal(first.text.includes("BOARD DUEL"), false);
    assert.ok(first.text.indexOf("clock A") > first.prefix.length);

    const closed = assembleTraderUserMessage({
      ...shared,
      duelSummary: "BOARD DUEL vs BBB.US: wins 1, losses 0, even 0, net 1.",
      bookAndClock: "BOOK\nclock B",
      workingMemory: '{"next_question":"close"}',
    });
    assert.ok(closed.prefix.includes("BOARD DUEL vs BBB.US"));
    assert.ok(closed.prefix.startsWith(first.prefix));
    assert.ok(closed.text.indexOf("clock B") > closed.prefix.length);
  });

  it("keeps chat off the trader schema and the trader prefix", () => {
    assert.equal(traderResponseFormat(false), undefined);
    assert.equal(traderResponseFormat(true).properties.action.enum[0], "CALL_TOOL");
    assert.equal(BUYDY_AGENT_SYSTEM_PROMPT.includes("gate_verification"), false);
    assert.equal(BUYDY_AGENT_SYSTEM_PROMPT.includes("PLAYBOOK: continuous-paper-loop"), false);
    assert.equal(TRADER_GATE_PROMPT.includes("CLOSE_QUALIFIED"), true);
    assert.equal(BUYDY_AGENT_SYSTEM_PROMPT === TRADER_GATE_PROMPT, false);
  });
});
