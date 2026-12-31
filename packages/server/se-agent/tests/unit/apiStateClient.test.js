import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createApiStateClient } from "../../src/providers/createApiStateClient.js";
import { installHttpAgentState } from "../../src/store/installHttpAgentState.js";
import { insertJournalEntry, listJournalEntries } from "../../src/journal/agentTraderJournal.js";
import { installAgentStateBackend } from "../../src/store/agentStateBackend.js";

describe("HTTP agent state client", () => {
  it("calls the state routes and se-agent has no se-mongo import", async () => {
    const calls = [];
    const fetchFn = async (url, init = {}) => {
      calls.push({ url, method: init.method || "GET", body: init.body || null });
      if (String(url).includes("/journal") && (init.method || "GET") === "POST") {
        return {
          ok: true,
          status: 201,
          text: async () => JSON.stringify({ entry: { kind: "cycle", userId: "u1" } }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ entries: [{ kind: "cycle", userId: "u1" }] }),
      };
    };
    installHttpAgentState({
      baseUrl: "https://app.buydy.co",
      headers: { authorization: "Bearer test" },
      fetchFn,
    });
    const saved = await insertJournalEntry({ kind: "cycle", userId: "other" });
    const rows = await listJournalEntries({ limit: 5 });
    assert.equal(saved.userId, "u1");
    assert.equal(rows.length, 1);
    assert.equal(calls[0].url, "https://app.buydy.co/api/v1/agent/v1/state/journal");
    assert.equal(JSON.parse(calls[0].body).userId, undefined);
    const pkg = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
    assert.equal(pkg.includes("@buydy/se-mongo"), false);
    const dbDoor = readFileSync(
      new URL("../../src/store/agentStateDb.js", import.meta.url),
      "utf8"
    );
    assert.equal(dbDoor.includes("@buydy/se-mongo"), false);
    installAgentStateBackend(null);
    createApiStateClient({ baseUrl: "https://app.buydy.co", fetchFn });
  });

  it("sends the token of a sign-in made after the client was created", async () => {
    let token = "";
    const sent = [];
    installHttpAgentState({
      baseUrl: "https://app.buydy.co",
      headers: () => (token ? { authorization: `Bearer ${token}` } : {}),
      fetchFn: async (_url, init) => {
        sent.push(init.headers.authorization);
        return { ok: true, status: 200, text: async () => JSON.stringify({ entries: [] }) };
      },
    });
    await listJournalEntries({ limit: 1 });
    token = "later";
    await listJournalEntries({ limit: 1 });
    installAgentStateBackend(null);
    assert.deepEqual(sent, [undefined, "Bearer later"]);
  });

  it("sends a large document compressed and complete", async () => {
    let init = null;
    const client = createApiStateClient({
      baseUrl: "https://app.buydy.co",
      fetchFn: async (_url, sent) => {
        init = sent;
        return { ok: true, status: 200, text: async () => "{}" };
      },
    });
    const store = client.createResearchStore();
    await store.saveCase({ symbol: "A.US" });
    assert.equal(typeof init.body, "string");
    const note = "evidence ".repeat(200_000);
    await store.saveCase({ symbol: "A.US", note });
    assert.equal(init.headers["content-encoding"], "gzip");
    assert.ok(init.body.length < 1024 * 1024);
    assert.equal(JSON.parse(gunzipSync(init.body).toString()).args[0].note, note);
  });

  function replies(...queue) {
    const bodies = [];
    const waits = [];
    const client = createApiStateClient({
      baseUrl: "https://app.buydy.co",
      sleep: async (ms) => waits.push(ms),
      fetchFn: async (_url, init) => {
        bodies.push(JSON.parse(init.body || "null"));
        const status = queue.length > 1 ? queue.shift() : queue[0];
        return {
          ok: status < 400,
          status,
          headers: new Headers({ "retry-after": "7" }),
          text: async () => JSON.stringify({ result: null }),
        };
      },
    });
    return { store: client.createResearchStore(), bodies, waits };
  }

  it("never sends a row's database id or owner back", async () => {
    const { store, bodies } = replies(200);
    await store.saveCase({ _id: "6b36", userId: "u1", symbol: "AAPL.US", callsUsed: 2 });
    assert.deepEqual(bodies[0].args, [{ symbol: "AAPL.US", callsUsed: 2 }]);
  });

  it("waits out a rate limit, and repeats a failed write only when that is safe", async () => {
    const limited = replies(429, 200);
    await limited.store.bumpPass();
    assert.deepEqual(limited.waits, [7000]);
    const saved = replies(503, 200);
    await saved.store.saveCase({ symbol: "A.US" });
    assert.equal(saved.bodies.length, 2);
    const once = replies(503, 200);
    await assert.rejects(once.store.bumpPass());
    assert.equal(once.bodies.length, 1);
  });
});
