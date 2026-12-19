import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assembleModelMessages,
  contextTokenBudget,
  DEFAULT_CONTEXT_TOKENS,
  estimatePromptTokens,
  fitPromptToContext,
} from "../../src/assembleModelMessages.js";

describe("assembleModelMessages", () => {
  it("clips older assistant prose and keeps the latest reply plus tool_use", () => {
    const long = `Thought. ${"x".repeat(500)}`;
    const messages = [
      { role: "user", content: "start" },
      {
        role: "assistant",
        content: [
          { type: "text", text: long },
          { type: "tool_use", id: "1", name: "screen_stocks_heatmap", input: {} },
        ],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "1", content: '{"companies":[]}' }],
      },
      {
        role: "assistant",
        content: [{ type: "text", text: "Latest short reply before the next tool." }],
      },
    ];
    const assembled = assembleModelMessages(messages);
    const oldText = assembled[1].content.find((block) => block.type === "text").text;
    assert.ok(oldText.length <= 401);
    assert.ok(oldText.endsWith("…"));
    assert.equal(
      assembled[1].content.find((block) => block.type === "tool_use").name,
      "screen_stocks_heatmap"
    );
    assert.equal(
      assembled[3].content.find((block) => block.type === "text").text,
      "Latest short reply before the next tool."
    );
  });
});

const toolRound = (content) => ({ role: "user", content: [{ type: "tool_result", content }] });
const resultOf = (message) => message.content[0].content;

describe("assembleModelMessages tool rounds", () => {
  it("digests rounds older than the last two and projects recent ones", () => {
    const state = JSON.stringify({
      state: "OPEN",
      nextAction: "dig",
      symbols: ["A", "B"],
      cached: true,
    });
    const heatmap = JSON.stringify({
      viewId: "v1",
      matchedCountAfterFilter: 3,
      companies: [{ symbol: "A" }],
    });
    const out = assembleModelMessages([
      toolRound(state),
      toolRound(heatmap),
      toolRound("plain   text"),
      toolRound(heatmap),
    ]);
    assert.equal(
      resultOf(out[0]),
      '{"state":"OPEN","summary":"dig","findings":null,"reason":null,"operation":null,"symbols":["A","B"],"cached":true}'
    );
    assert.equal(
      resultOf(out[1]),
      '{"digest":true,"viewId":"v1","matched":3,"symbols":["A"],"symbol":"A","error":null}'
    );
    assert.equal(resultOf(out[2]), "plain   text");
    assert.equal(resultOf(out[3]), "viewId: v1\nmatched: 3");
  });

  it("clips a long recent result: slim companies JSON, else a cut with an ellipsis", () => {
    const companies = Array.from({ length: 40 }, (_, i) => ({ id: i, blob: "x".repeat(200) }));
    const long = JSON.stringify({ companies });
    const slim = JSON.parse(resultOf(assembleModelMessages([toolRound(long)])[0]));
    assert.equal(slim.clipped, true);
    assert.equal(slim.companies.length, 6);
    assert.deepEqual(slim.companies[0], {
      symbol: null,
      name: null,
      sector: null,
      industry: null,
      countryISO: null,
      opportunityScore: null,
      raw: null,
      percentiles: null,
    });
    const text = resultOf(assembleModelMessages([toolRound("y".repeat(7000))])[0]);
    assert.equal(text, `${"y".repeat(6000)}…`);
    const object = assembleModelMessages([toolRound({ a: 1 })]);
    assert.equal(resultOf(object[0]), '{"a":1}');
  });
});

describe("prompt context budget", () => {
  it("estimates tokens at four chars each and reads the context window from env", () => {
    assert.equal(
      estimatePromptTokens([{ content: "abcde" }, { content: [{ text: "abc" }, "d"] }]),
      3
    );
    assert.equal(contextTokenBudget({ OLLAMA_NUM_CTX: "1000" }), 850);
    assert.equal(contextTokenBudget({}), Math.floor(DEFAULT_CONTEXT_TOKENS * 0.85));
  });

  it("shortens an unreadable filing note and leaves a fitting prompt alone", () => {
    const note = `UNREADABLE ${"z".repeat(200)}`;
    const fitted = fitPromptToContext([{ role: "user", content: `intro\n\n${note}` }], {
      budgetTokens: 10,
    });
    assert.equal(fitted[0].content, "intro\n\nUNREADABLE filing.");
    const small = [{ role: "user", content: "short" }];
    assert.equal(fitPromptToContext(small, { budgetTokens: 10 }), small);
  });
});
