import assert from "node:assert/strict";
import test from "node:test";
import { unloadOllamaModel } from "../../src/unloadModel.js";

const env = { OLLAMA_MODEL: "qwen3.5:9b", OLLAMA_BASE_URL: "http://127.0.0.1:11434" };

test("unload posts keep_alive 0 for the configured model", async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200 };
  };
  const result = await unloadOllamaModel({ env, fetchFn });
  assert.deepEqual(result, { unloaded: true });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/generate$/);
  assert.equal(calls[0].body.model, "qwen3.5:9b");
  assert.equal(calls[0].body.keep_alive, 0);
});

test("an unreachable Ollama is reported, not thrown", async () => {
  const fetchFn = async () => {
    const err = new Error("connect ECONNREFUSED");
    err.code = "ECONNREFUSED";
    throw err;
  };
  const result = await unloadOllamaModel({ env, fetchFn });
  assert.equal(result.unloaded, false);
  assert.equal(result.reason, "ECONNREFUSED");
});

test("a non-200 response is reported as not unloaded", async () => {
  const fetchFn = async () => ({ ok: false, status: 503 });
  const result = await unloadOllamaModel({ env, fetchFn });
  assert.deepEqual(result, { unloaded: false, reason: "ollama_http_503" });
});
