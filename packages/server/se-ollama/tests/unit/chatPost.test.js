import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { completeOllamaMessages } from "../../src/completeMessages.js";

/** A model server that answers `/api/chat` after `delayMs`, as Ollama does while it reads a prompt. */
async function slowModel(delayMs, run) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (part) => (raw += part));
    req.on("end", () => {
      if (req.url !== "/api/chat") {
        res.end(JSON.stringify({ models: [] }));
        return;
      }
      seen.push(JSON.parse(raw));
      setTimeout(() => {
        res.write(
          `${JSON.stringify({ message: { role: "assistant", content: "Hel" } })}\n`,
        );
        res.end(
          `${JSON.stringify({ message: { content: "lo é" }, done: true, done_reason: "stop" })}\n`,
        );
      }, delayMs).unref();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, seen);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const ask = (baseUrl, extra) =>
  completeOllamaMessages({
    baseUrl,
    model: "m",
    numCtx: 4096,
    messages: [{ role: "user", content: "héllo" }],
    ...extra,
  });

test("a real request streams back whole, without global fetch and its 300 s limit", async (t) => {
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, init) => {
    assert.ok(
      !String(url).endsWith("/api/chat"),
      "the chat call must not use fetch",
    );
    return real(url, init);
  });
  await slowModel(50, async (base, seen) => {
    const reply = await ask(base);
    assert.equal(reply.text, "Hello é");
    assert.equal(seen[0].messages.at(-1).content, "héllo");
  });
});

test("our deadline is named; a stop is not reported as a slow model", async () => {
  await slowModel(5_000, async (base) => {
    await assert.rejects(ask(base, { timeoutMs: 60 }), {
      reason: "model_timeout",
    });
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 60);
    await assert.rejects(ask(base, { signal: stop.signal }), (err) => {
      assert.notEqual(err.reason, "model_timeout");
      return /abort/i.test(err.message);
    });
  });
});
