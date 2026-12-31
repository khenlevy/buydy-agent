import assert from "node:assert/strict";
import test from "node:test";
import { replyTokenBudget } from "../../src/llm/replyBudget.js";
import { requestModelReply } from "../../src/agentLoop/modelTurn.js";

const budget = { tokens: 1120, stretch: 1696 };
const cutOff = { truncated: true, text: "", thinking: "...", toolUseBlocks: [] };
const answer = { truncated: false, text: "{}", toolUseBlocks: [] };

function recorder(replies) {
  const calls = [];
  const callModel = async (maxTokens, options = {}) => {
    calls.push([maxTokens, options.think]);
    return replies[calls.length - 1];
  };
  return { calls, callModel };
}

test("a reply cut off while thinking is asked again with thinking off", async () => {
  const { calls, callModel } = recorder([cutOff, answer]);
  const out = await requestModelReply({}, { think: true, budget, callModel }, 0);
  assert.deepEqual(calls, [
    [1120, undefined],
    [1696, false],
  ]);
  assert.equal(out.response, answer);
  assert.equal(out.usedCap, 1696);
});

test("a finished reply is asked once", async () => {
  const { calls, callModel } = recorder([answer]);
  await requestModelReply({}, { think: true, budget, callModel }, 0);
  assert.equal(calls.length, 1);
});

test("a decision step, whose first budget is already the largest, is retried too", async () => {
  const { calls, callModel } = recorder([cutOff, answer]);
  const decision = replyTokenBudget({ decision: true, env: {} });
  assert.equal(decision.stretch, decision.tokens);
  const out = await requestModelReply({}, { think: true, budget: decision, callModel }, 0);
  assert.equal(calls[1][1], false);
  assert.equal(out.response, answer);
});
