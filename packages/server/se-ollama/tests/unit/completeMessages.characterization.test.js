import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  completeOllamaMessages,
  extractInlineToolCalls,
  stripThinkBlocks,
  toOpenAiMessages,
  toOpenAiToolDefinitions,
} from "../../src/index.js";
import { splitThinkBlocks } from "../../src/completeMessages.js";

const BASE = "http://127.0.0.1:11434";

function ndjsonResponse(objs, init = { status: 200 }) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const obj of objs) controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
      controller.close();
    },
  });
  return new Response(stream, init);
}

function recordingFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({
      url: String(url),
      init,
      body: init.body ? JSON.parse(init.body) : null,
    });
    return handler(String(url), init, calls);
  };
  fn.calls = calls;
  return fn;
}

function openAiReply(data) {
  return { ok: true, json: async () => data };
}

describe("toOpenAiToolDefinitions", () => {
  it("maps input_schema, parameters and default schema", () => {
    assert.deepEqual(toOpenAiToolDefinitions(), []);
    assert.deepEqual(toOpenAiToolDefinitions(null), []);
    assert.deepEqual(
      toOpenAiToolDefinitions([{ name: "a" }, { name: "b", parameters: { x: 1 } }]),
      [
        {
          type: "function",
          function: {
            name: "a",
            description: "",
            parameters: { type: "object", properties: {} },
          },
        },
        {
          type: "function",
          function: { name: "b", description: "", parameters: { x: 1 } },
        },
      ]
    );
  });
});

describe("toOpenAiMessages", () => {
  it("handles system trim, assistant text + tool_use, user tool_result and text", () => {
    const out = toOpenAiMessages(
      [
        null,
        "bad",
        { role: "user", content: "hi" },
        { role: "assistant", content: { not: "array" } },
        {
          role: "assistant",
          content: [
            { type: "text", text: "a" },
            { type: "text", text: "   " },
            { type: "tool_use", name: "t1" },
            { type: "tool_use", id: "x", name: "t2", input: { q: 1 } },
            { type: "text", text: "b" },
          ],
        },
        {
          role: "user",
          content: [
            { type: "tool_result", content: { ok: 1 } },
            { type: "text", text: "u1" },
            { type: "tool_result", tool_use_id: "x", content: "s" },
            { type: "tool_result", tool_use_id: "y" },
            { type: "text", text: "u2" },
          ],
        },
        { role: "system", content: [{ type: "text", text: "ignored" }] },
        { role: "assistant", content: [] },
      ],
      "  sys  "
    );
    assert.deepEqual(out, [
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: "a\nb",
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "t1", arguments: "{}" },
          },
          {
            id: "x",
            type: "function",
            function: { name: "t2", arguments: '{"q":1}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: '{"ok":1}' },
      { role: "tool", tool_call_id: "x", content: "s" },
      { role: "tool", tool_call_id: "y", content: "{}" },
      { role: "user", content: "u1\nu2" },
      { role: "assistant", content: "" },
    ]);
  });

  it("omits system when prompt is blank or not a string", () => {
    assert.deepEqual(toOpenAiMessages([], "  "), []);
    assert.deepEqual(toOpenAiMessages([], 5), []);
  });
});

describe("text parsing helpers", () => {
  it("extractInlineToolCalls handles non-strings, bad JSON, input key and index ids", () => {
    assert.deepEqual(extractInlineToolCalls(null), {
      cleanedText: "",
      inlineCalls: [],
    });
    assert.deepEqual(extractInlineToolCalls("plain"), {
      cleanedText: "plain",
      inlineCalls: [],
    });
    const res = extractInlineToolCalls(
      'x <tool_call>not json</tool_call> y <tool_call>{"name":" n ","input":{"a":1}}</tool_call>' +
        '<tool_call>{"name":"m","arguments":"{\\"b\\":2}"}</tool_call>'
    );
    assert.equal(res.cleanedText, "x  y");
    assert.deepEqual(res.inlineCalls, [
      { type: "tool_use", id: "inline_call_2", name: "n", input: { a: 1 } },
      { type: "tool_use", id: "inline_call_3", name: "m", input: { b: 2 } },
    ]);
  });

  it("splitThinkBlocks / stripThinkBlocks", () => {
    assert.deepEqual(splitThinkBlocks(undefined), { thinking: "", text: "" });
    assert.deepEqual(splitThinkBlocks("<think> a </think>B<think></think><think>c</think>"), {
      thinking: "a\n\nc",
      text: "B",
    });
    assert.equal(stripThinkBlocks("<think>x</think> answer "), "answer");
  });
});

describe("completeOllamaMessages validation and request building", () => {
  it("validates model and messages", async () => {
    await assert.rejects(
      completeOllamaMessages({ model: " ", messages: [{}] }),
      /model is required/
    );
    await assert.rejects(completeOllamaMessages({ model: "m", messages: [] }), /messages array/);
    await assert.rejects(
      completeOllamaMessages({
        baseUrl: "http://10.0.0.1:1",
        model: "m",
        messages: [{ role: "user", content: "x" }],
      }),
      /Security gate blocked/
    );
  });

  it("OpenAI path: /no_think prefix, tools + tool_choice, json ignored with tools, base normalization, auth", async () => {
    const fetchFn = recordingFetch(() =>
      openAiReply({
        choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
      })
    );
    await completeOllamaMessages({
      baseUrl: `${BASE}/v1/`,
      apiKey: "",
      model: " m ",
      systemPrompt: "S",
      messages: [{ role: "user", content: "x" }],
      tools: [{ name: "t" }],
      responseFormat: "json",
      numCtx: 2048,
      maxTokens: 7,
      fetchFn,
    });
    assert.equal(fetchFn.calls.length, 1);
    const [call] = fetchFn.calls;
    assert.equal(call.url, `${BASE}/v1/chat/completions`);
    assert.equal(call.init.headers.authorization, "Bearer ollama");
    assert.deepEqual(call.body, {
      model: "m",
      messages: [
        { role: "system", content: "/no_think\nS" },
        { role: "user", content: "x" },
      ],
      temperature: 0.1,
      max_tokens: 7,
      stream: false,
      think: false,
      tools: toOpenAiToolDefinitions([{ name: "t" }]),
      tool_choice: "auto",
    });
  });

  it("OpenAI path: json response_format and think=true keeps system", async () => {
    const fetchFn = recordingFetch(() => openAiReply({ choices: [] }));
    await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      systemPrompt: "S",
      think: true,
      messages: [{ role: "user", content: "x" }],
      responseFormat: "json",
      fetchFn,
    });
    assert.equal(fetchFn.calls[0].body.messages[0].content, "S");
    assert.equal(fetchFn.calls[0].body.think, true);
    assert.deepEqual(fetchFn.calls[0].body.response_format, {
      type: "json_object",
    });
  });

  it("native path: body shape, json format, tools without tool_choice, tool names", async () => {
    const fetchFn = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) return { ok: false };
      return ndjsonResponse([{ message: { content: "hi" }, done: true, done_reason: "stop" }]);
    });
    await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      numCtx: 5000.4,
      maxTokens: 9,
      messages: [
        { role: "user", content: "x" },
        {
          role: "assistant",
          content: [{ type: "tool_use", id: "c1", name: "t", input: { a: 1 } }],
        },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "c1", content: "r" }],
        },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "zz", content: "r2" }],
        },
      ],
      tools: [{ name: "t" }],
      responseFormat: "json",
      fetchFn,
    });
    assert.equal(fetchFn.calls[0].url, `${BASE}/api/ps`);
    const chat = fetchFn.calls[1];
    assert.equal(chat.url, `${BASE}/api/chat`);
    assert.deepEqual(chat.body, {
      model: "m",
      messages: [
        { role: "user", content: "x" },
        {
          role: "assistant",
          content: "",
          tool_calls: [{ id: "c1", function: { name: "t", arguments: { a: 1 } } }],
        },
        { role: "tool", content: "r", tool_call_id: "c1", tool_name: "t" },
        { role: "tool", content: "r2", tool_call_id: "zz", tool_name: "" },
      ],
      stream: true,
      think: false,
      shift: true,
      keep_alive: "30m",
      options: { temperature: 0.1, num_ctx: 5000, num_predict: 9 },
      tools: toOpenAiToolDefinitions([{ name: "t" }]),
    });
  });

  it("native path: json format without tools", async () => {
    const fetchFn = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) throw new Error("down");
      return ndjsonResponse([{ message: { content: "{}" }, done: true }]);
    });
    await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      numCtx: 8192,
      messages: [{ role: "user", content: "x" }],
      responseFormat: "json",
      fetchFn,
    });
    assert.equal(fetchFn.calls[1].body.format, "json");
  });
});

describe("completeOllamaMessages model context unload", () => {
  it("unloads a loaded model whose context differs", async () => {
    const fetchFn = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) {
        return {
          ok: true,
          json: async () => ({
            models: [{ name: "m:latest", context_length: 4096 }],
          }),
        };
      }
      if (url.endsWith("/api/generate")) return { ok: true };
      return ndjsonResponse([{ message: { content: "a" }, done: true }]);
    });
    await completeOllamaMessages({
      baseUrl: BASE,
      apiKey: "k",
      model: "m",
      numCtx: 8192,
      messages: [{ role: "user", content: "x" }],
      fetchFn,
    });
    assert.deepEqual(
      fetchFn.calls.map((c) => c.url),
      [`${BASE}/api/ps`, `${BASE}/api/generate`, `${BASE}/api/chat`]
    );
    assert.deepEqual(fetchFn.calls[1].body, { model: "m", keep_alive: 0 });
    assert.equal(fetchFn.calls[1].init.headers.authorization, "Bearer k");
  });

  it("does not unload when context matches, model absent, or unload rejects", async () => {
    for (const models of [
      [{ model: "m", context_length: 8192 }],
      [{ model: "other", context_length: 1 }],
      "x",
    ]) {
      const fetchFn = recordingFetch((url) => {
        if (url.endsWith("/api/ps")) return { ok: true, json: async () => ({ models }) };
        return ndjsonResponse([{ message: { content: "a" }, done: true }]);
      });
      await completeOllamaMessages({
        baseUrl: BASE,
        model: "m",
        numCtx: 8192,
        messages: [{ role: "user", content: "x" }],
        fetchFn,
      });
      assert.deepEqual(
        fetchFn.calls.map((c) => c.url),
        [`${BASE}/api/ps`, `${BASE}/api/chat`]
      );
    }
    const rejecting = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) {
        return {
          ok: true,
          json: async () => ({ models: [{ model: "m", context_length: 1 }] }),
        };
      }
      if (url.endsWith("/api/generate")) return Promise.reject(new Error("x"));
      return ndjsonResponse([{ message: { content: "a" }, done: true }]);
    });
    const res = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      numCtx: 8192,
      messages: [{ role: "user", content: "x" }],
      fetchFn: rejecting,
    });
    assert.equal(res.text, "a");
  });

  it("regression: /api/ps answering JSON null does not crash the completion", async () => {
    const fetchFn = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) return { ok: true, json: async () => null };
      return ndjsonResponse([{ message: { content: "a" }, done: true }]);
    });
    const res = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      numCtx: 8192,
      messages: [{ role: "user", content: "x" }],
      fetchFn,
    });
    assert.equal(res.text, "a");
  });
});

describe("completeOllamaMessages errors and retry", () => {
  it("retries native once at num_ctx 8192 on a context load error", async () => {
    let chats = 0;
    const fetchFn = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) return { ok: false };
      chats += 1;
      if (chats === 1)
        return {
          ok: false,
          status: 500,
          text: async () => "model requires more system memory",
        };
      return ndjsonResponse([{ message: { content: "a" }, done: true }]);
    });
    const res = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      numCtx: 20480,
      messages: [{ role: "user", content: "x" }],
      fetchFn,
    });
    const chatBodies = fetchFn.calls.filter((c) => c.url.endsWith("/api/chat")).map((c) => c.body);
    assert.deepEqual(
      chatBodies.map((b) => b.options.num_ctx),
      [20480, 8192]
    );
    assert.equal(res.text, "a");
  });

  it("throws with status and truncated body; no retry at 8192 or for 4xx", async () => {
    const long = "x".repeat(500);
    const fetchFn = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) return { ok: false };
      return {
        ok: false,
        status: 500,
        text: async () => `out of memory ${long}`,
      };
    });
    await assert.rejects(
      completeOllamaMessages({
        baseUrl: BASE,
        model: "m",
        numCtx: 8192,
        messages: [{ role: "user", content: "x" }],
        fetchFn,
      }),
      (err) => err.message === `Ollama API error 500: ${`out of memory ${long}`.slice(0, 400)}`
    );
    const f2 = recordingFetch(() => ({
      ok: false,
      status: 400,
      text: async () => Promise.reject(new Error("x")),
    }));
    await assert.rejects(
      completeOllamaMessages({
        baseUrl: BASE,
        model: "m",
        messages: [{ role: "user", content: "x" }],
        fetchFn: f2,
      }),
      /^Error: Ollama API error 400: $/
    );
  });

  it("throws on an error line in the native stream", async () => {
    const fetchFn = recordingFetch((url) => {
      if (url.endsWith("/api/ps")) return { ok: false };
      return ndjsonResponse([{ message: { content: "a" } }, { error: "boom" }]);
    });
    await assert.rejects(
      completeOllamaMessages({
        baseUrl: BASE,
        model: "m",
        numCtx: 8192,
        messages: [{ role: "user", content: "x" }],
        fetchFn,
      }),
      /Ollama stream error: boom/
    );
  });

  it("passes an aborted signal through when the caller signal is already aborted", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    let seen;
    await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      messages: [{ role: "user", content: "x" }],
      signal: ctrl.signal,
      fetchFn: async (_url, init) => {
        seen = init.signal.aborted;
        return openAiReply({ choices: [] });
      },
    });
    assert.equal(seen, true);
  });

  it("aborts the request when the caller signal fires later", async () => {
    const ctrl = new AbortController();
    let seen;
    await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      messages: [{ role: "user", content: "x" }],
      signal: ctrl.signal,
      fetchFn: async (_url, init) => {
        ctrl.abort();
        seen = init.signal.aborted;
        return openAiReply({ choices: [] });
      },
    });
    assert.equal(seen, true);
  });
});

describe("completeOllamaMessages response parsing", () => {
  it("OpenAI: reasoning fields, think blocks, inline calls, id and usage", async () => {
    const res = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      messages: [{ role: "user", content: "x" }],
      fetchFn: async () =>
        openAiReply({
          id: "abc",
          model: "served",
          choices: [
            {
              message: {
                content:
                  '<think>t1</think>Hello <tool_call>{"name":"go","arguments":{"a":1}}</tool_call>',
                reasoning: "r1",
                reasoning_content: " ",
                thinking: "r2",
              },
              finish_reason: "length",
            },
          ],
          usage: { prompt_tokens: "3", completion_tokens: 4 },
        }),
    });
    assert.deepEqual(res, {
      id: "abc",
      model: "served",
      stopReason: "tool_use",
      content: [
        { type: "text", text: "Hello" },
        { type: "tool_use", id: "inline_call_1", name: "go", input: { a: 1 } },
      ],
      toolUseBlocks: [{ type: "tool_use", id: "inline_call_1", name: "go", input: { a: 1 } }],
      text: "Hello",
      thinking: "r1\n\nr2\n\nt1",
      truncated: false,
      usage: { inputTokens: 3, outputTokens: 4 },
    });
  });

  it("OpenAI: structured calls win over inline, truncation and finish reason defaults", async () => {
    const res = await completeOllamaMessages({
      baseUrl: BASE,
      model: " m ",
      messages: [{ role: "user", content: "x" }],
      fetchFn: async () =>
        openAiReply({
          choices: [
            {
              message: {
                content: '<tool_call>{"name":"inline"}</tool_call>',
                tool_calls: [
                  { function: { name: "s", arguments: '{"z":1}' } },
                  { function: {} },
                  { id: "k", function: { name: "s2", arguments: "[1]" } },
                ],
              },
            },
          ],
        }),
    });
    assert.deepEqual(res.toolUseBlocks, [
      { type: "tool_use", id: "call_1", name: "s", input: { z: 1 } },
      { type: "tool_use", id: "k", name: "s2", input: {} },
    ]);
    assert.equal(res.id, null);
    assert.equal(res.model, "m");
    assert.equal(res.text, "");

    const plain = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      messages: [{ role: "user", content: "x" }],
      fetchFn: async () =>
        openAiReply({
          choices: [{ message: { content: "cut" }, finish_reason: "length" }],
        }),
    });
    assert.equal(plain.stopReason, "length");
    assert.equal(plain.truncated, true);
    assert.deepEqual(plain.usage, { inputTokens: 0, outputTokens: 0 });

    const empty = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      messages: [{ role: "user", content: "x" }],
      fetchFn: async () => openAiReply({}),
    });
    assert.deepEqual(empty, {
      id: null,
      model: "m",
      stopReason: "end_turn",
      content: [],
      toolUseBlocks: [],
      text: "",
      thinking: "",
      truncated: false,
      usage: { inputTokens: 0, outputTokens: 0 },
    });
  });

  it("native: inline calls, length truncation, string arguments, think blocks", async () => {
    const run = (objs) =>
      completeOllamaMessages({
        baseUrl: BASE,
        model: "m",
        numCtx: 8192,
        messages: [{ role: "user", content: "x" }],
        fetchFn: async (url) => (url.endsWith("/api/ps") ? { ok: false } : ndjsonResponse(objs)),
      });

    const inline = await run([
      {
        model: "served",
        message: {
          content: '<think>a</think>T<tool_call>{"name":"go"}</tool_call>',
          thinking: "f",
        },
        done: true,
        done_reason: "length",
        prompt_eval_count: 10,
        prompt_eval_cached_count: 20,
        eval_count: 3,
      },
    ]);
    assert.deepEqual(inline, {
      id: null,
      model: "served",
      stopReason: "tool_use",
      content: [
        { type: "text", text: "T" },
        { type: "tool_use", id: "inline_call_1", name: "go", input: {} },
      ],
      toolUseBlocks: [{ type: "tool_use", id: "inline_call_1", name: "go", input: {} }],
      text: "T",
      thinking: "f\n\na",
      usage: { inputTokens: 0, outputTokens: 3 },
      truncated: true,
    });

    const structured = await run([
      {
        message: {
          content: "Note",
          tool_calls: [
            { function: { name: "s", arguments: '{"q":2}' } },
            { function: { name: "" } },
          ],
        },
        done: true,
        done_reason: "length",
      },
    ]);
    assert.deepEqual(structured, {
      id: null,
      model: "m",
      stopReason: "tool_use",
      content: [
        { type: "text", text: "Note" },
        { type: "tool_use", id: "call_1", name: "s", input: { q: 2 } },
      ],
      toolUseBlocks: [{ type: "tool_use", id: "call_1", name: "s", input: { q: 2 } }],
      text: "Note",
      thinking: "",
      usage: { inputTokens: 0, outputTokens: 0 },
      truncated: false,
    });

    const stop = await run([{ message: { content: "done" }, done: true }]);
    assert.equal(stop.stopReason, "stop");
    assert.equal(stop.truncated, false);
  });

  it("native: falls back to text() NDJSON and single JSON when no stream body", async () => {
    const run = (raw) =>
      completeOllamaMessages({
        baseUrl: BASE,
        model: "m",
        numCtx: 8192,
        messages: [{ role: "user", content: "x" }],
        fetchFn: async (url) =>
          url.endsWith("/api/ps") ? { ok: false } : { ok: true, text: async () => raw },
      });
    const multi = await run(
      `${JSON.stringify({ message: { content: "a", thinking: "t" } })}\n\n${JSON.stringify({ message: { content: "b" }, done_reason: "stop", eval_count: 2 })}\n`
    );
    assert.equal(multi.text, "ab");
    assert.equal(multi.thinking, "t");
    assert.equal(multi.usage.outputTokens, 2);

    const single = await run(JSON.stringify({ message: { content: "one" }, eval_count: 1 }));
    assert.equal(single.text, "one");

    const viaJson = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      numCtx: 8192,
      messages: [{ role: "user", content: "x" }],
      fetchFn: async (url) =>
        url.endsWith("/api/ps")
          ? { ok: false }
          : {
              ok: true,
              text: async () => "  \n",
              json: async () => ({ message: { content: "j" } }),
            },
    });
    assert.equal(viaJson.text, "j");
  });

  it("native: stream with a final line lacking a newline", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(`${JSON.stringify({ message: { content: "a" } })}\n{"message":{"con`)
        );
        controller.enqueue(encoder.encode(`tent":"b"},"done_reason":"stop"}`));
        controller.close();
      },
    });
    const res = await completeOllamaMessages({
      baseUrl: BASE,
      model: "m",
      numCtx: 8192,
      messages: [{ role: "user", content: "x" }],
      fetchFn: async (url) => (url.endsWith("/api/ps") ? { ok: false } : new Response(body)),
    });
    assert.equal(res.text, "ab");
  });
});
