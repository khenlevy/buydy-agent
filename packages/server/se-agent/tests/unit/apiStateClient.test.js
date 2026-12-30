import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    const dbDoor = readFileSync(new URL("../../src/store/agentStateDb.js", import.meta.url), "utf8");
    assert.equal(dbDoor.includes("@buydy/se-mongo"), false);
    installAgentStateBackend(null);
    createApiStateClient({ baseUrl: "https://app.buydy.co", fetchFn });
  });
});
