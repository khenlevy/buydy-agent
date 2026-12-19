import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertLoopbackOrAllowedHost,
  completeOllamaMessages,
  extractInlineToolCalls,
  toOpenAiMessages,
  toOpenAiToolDefinitions,
} from "../../src/index.js";

describe("@buydy/se-ollama security & message transforms", () => {
  it("allows loopback addresses by default and blocks non-loopback hosts", () => {
    const parsed = assertLoopbackOrAllowedHost("http://127.0.0.1:11434");
    assert.equal(parsed.hostname, "127.0.0.1");

    assert.throws(
      () => assertLoopbackOrAllowedHost("http://192.168.1.50:11434"),
      /OLLAMA_NON_LOOPBACK_BLOCKED|Security gate blocked/
    );
  });

  it("allows internal container hostname when allowRemoteHost and allowedHosts match", () => {
    const parsed = assertLoopbackOrAllowedHost("http://ollama:11434", {
      allowRemoteHost: true,
      allowedHosts: ["ollama"],
    });
    assert.equal(parsed.hostname, "ollama");
  });

  it("converts Anthropic tool definitions and messages to OpenAI format", () => {
    const tools = toOpenAiToolDefinitions([
      {
        name: "screen_stocks_heatmap",
        description: "Screen heatmap",
        input_schema: { type: "object", properties: { limit: { type: "integer" } } },
      },
    ]);
    assert.equal(tools.length, 1);
    assert.equal(tools[0].function.name, "screen_stocks_heatmap");

    const messages = toOpenAiMessages(
      [
        { role: "user", content: "Check AAPL.US" },
        {
          role: "assistant",
          content: [
            { type: "tool_use", id: "call_1", name: "get_company_deep_dive", input: { symbols: ["AAPL.US"] } },
          ],
        },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "call_1", content: '{"ok":true}' }],
        },
      ],
      "System prompt"
    );
    assert.equal(messages[0].role, "system");
    assert.equal(messages[2].role, "assistant");
    assert.equal(messages[2].tool_calls[0].function.name, "get_company_deep_dive");
    assert.equal(messages[3].role, "tool");
  });

  it("extracts fallback <tool_call> tags from model text", () => {
    const { cleanedText, inlineCalls } = extractInlineToolCalls(
      'Checking metrics.\n<tool_call>{"name":"get_company_deep_dive","arguments":{"symbols":["TEL.OL"]}}</tool_call>'
    );
    assert.equal(cleanedText, "Checking metrics.");
    assert.equal(inlineCalls.length, 1);
    assert.equal(inlineCalls[0].name, "get_company_deep_dive");
    assert.deepEqual(inlineCalls[0].input, { symbols: ["TEL.OL"] });
  });

  it("streams NDJSON chunks on native /api/chat and aggregates thinking, tool_calls, and uncached tokens", async () => {
    const requests = [];
    const encoder = new TextEncoder();
    const chunks = [
      `${JSON.stringify({ model: "qwen3.5:9b", message: { role: "assistant", thinking: "Check SAP ", content: "" }, done: false })}\n`,
      `${JSON.stringify({
        model: "qwen3.5:9b",
        message: {
          role: "assistant",
          thinking: "deep dive.",
          content: "",
          tool_calls: [{ id: "call_9", function: { name: "get_company_deep_dive", arguments: { symbols: ["SAP.XETRA"] } } }],
        },
        done: false,
      })}\n`,
      `${JSON.stringify({
        model: "qwen3.5:9b",
        message: { role: "assistant", content: "" },
        done: true,
        done_reason: "stop",
        prompt_eval_count: 14000,
        prompt_eval_cached_count: 11500,
        eval_count: 85,
      })}\n`,
    ];

    const fakeFetch = async (url, init = {}) => {
      requests.push({ url, body: init.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith("/api/ps")) {
        return {
          ok: true,
          json: async () => ({ models: [{ model: "qwen3.5:9b", context_length: 20480 }] }),
        };
      }
      const stream = new ReadableStream({
        start(controller) {
          for (const part of chunks) controller.enqueue(encoder.encode(part));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { "content-type": "application/x-ndjson" } });
    };

    const res = await completeOllamaMessages({
      baseUrl: "http://127.0.0.1:11434",
      model: "qwen3.5:9b",
      numCtx: 20480,
      think: true,
      maxTokens: 1120,
      messages: [{ role: "user", content: "Research SAP.XETRA" }],
      tools: [
        {
          name: "get_company_deep_dive",
          description: "Deep dive",
          input_schema: { type: "object", properties: { symbols: { type: "array" } } },
        },
      ],
      fetchFn: fakeFetch,
    });

    const chatCall = requests.find((r) => String(r.url).endsWith("/api/chat"));
    assert.ok(chatCall);
    assert.equal(chatCall.body.stream, true);
    assert.equal(res.stopReason, "tool_use");
    assert.equal(res.thinking, "Check SAP deep dive.");
    assert.equal(res.toolUseBlocks.length, 1);
    assert.equal(res.toolUseBlocks[0].name, "get_company_deep_dive");
    assert.deepEqual(res.toolUseBlocks[0].input, { symbols: ["SAP.XETRA"] });
    assert.deepEqual(res.usage, { inputTokens: 2500, outputTokens: 85 });
  });

  it("sends a JSON schema as format and temperature 0", async () => {
    const requests = [];
    const schema = {
      type: "object",
      properties: { action: { type: "string" } },
      required: ["action"],
    };
    const fakeFetch = async (url, init = {}) => {
      requests.push({ url, body: init.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith("/api/ps")) {
        return { ok: true, json: async () => ({ models: [] }) };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"action":"CALL_TOOL"}' }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        }),
      };
    };
    await completeOllamaMessages({
      baseUrl: "http://127.0.0.1:11434",
      model: "qwen3.5:9b",
      messages: [{ role: "user", content: "close" }],
      responseFormat: schema,
      fetchFn: fakeFetch,
    });
    const chat = requests.find((row) => String(row.url).includes("/v1/chat/completions"));
    assert.equal(chat.body.temperature, 0);
    assert.deepEqual(chat.body.response_format, {
      type: "json_schema",
      json_schema: { name: "trader_turn", schema },
    });

    const native = [];
    const nativeFetch = async (url, init = {}) => {
      native.push({ url, body: init.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith("/api/ps")) {
        return { ok: true, json: async () => ({ models: [] }) };
      }
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `${JSON.stringify({ message: { role: "assistant", content: '{"action":"CALL_TOOL"}' }, done: true, done_reason: "stop", prompt_eval_count: 3, eval_count: 2 })}\n`
            )
          );
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    };
    await completeOllamaMessages({
      baseUrl: "http://127.0.0.1:11434",
      model: "qwen3.5:9b",
      numCtx: 20480,
      messages: [{ role: "user", content: "close" }],
      responseFormat: schema,
      fetchFn: nativeFetch,
    });
    const nativeChat = native.find((row) => String(row.url).endsWith("/api/chat"));
    assert.equal(nativeChat.body.options.temperature, 0);
    assert.deepEqual(nativeChat.body.format, schema);

    const plain = [];
    await completeOllamaMessages({
      baseUrl: "http://127.0.0.1:11434",
      model: "qwen3.5:9b",
      messages: [{ role: "user", content: "hello" }],
      fetchFn: async (url, init = {}) => {
        plain.push({ url, body: init.body ? JSON.parse(init.body) : null });
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: "hi" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1 },
          }),
        };
      },
    });
    const open = plain.find((row) => String(row.url).includes("/v1/chat/completions"));
    assert.equal(open.body.temperature, 0.1);
    assert.equal(open.body.response_format, undefined);
  });
});
