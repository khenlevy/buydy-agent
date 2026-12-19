import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createMemoryResearchStore,
  createMongoResearchStore,
} from "../../src/research/researchStore.js";

const NOW = new Date("2026-03-04T15:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const iso = (ms) => new Date(NOW.getTime() + ms).toISOString();

/** Records every collection call; `answers[method]` supplies canned results in order. */
function fakeDb(answers = {}) {
  const calls = [];
  const next = (method, fallback) => {
    const queue = answers[method];
    return queue && queue.length ? queue.shift() : fallback;
  };
  const cursor = (name, filter) => {
    const chain = { name, filter, sort: null, limit: null };
    return {
      sort(spec) {
        chain.sort = spec;
        return this;
      },
      limit(count) {
        chain.limit = count;
        return this;
      },
      async next() {
        calls.push(["find.next", chain]);
        return next("find.next", null);
      },
      async toArray() {
        calls.push(["find.toArray", chain]);
        return next("find.toArray", []);
      },
    };
  };
  const collection = (name) => ({
    async createIndex() {},
    async findOne(filter) {
      calls.push(["findOne", name, filter]);
      return next("findOne", null);
    },
    find(filter) {
      return cursor(name, filter);
    },
    async insertOne(doc) {
      calls.push(["insertOne", name, doc]);
      const error = next("insertOne", null);
      if (error) throw error;
    },
    async insertMany(docs, options) {
      calls.push(["insertMany", name, docs, options]);
    },
    async updateOne(filter, update, options) {
      calls.push(["updateOne", name, filter, update, options]);
      return next("updateOne", { matchedCount: 1 });
    },
    async deleteMany(filter) {
      calls.push(["deleteMany", name, filter]);
    },
    async findOneAndUpdate(filter, update, options) {
      calls.push(["findOneAndUpdate", name, filter, update, options]);
      return null;
    },
  });
  return { calls, getDb: async () => ({ collection }) };
}

describe("memory research store", () => {
  it("claims, refuses another open case, and refuses a symbol in cooldown", async () => {
    const store = createMemoryResearchStore();
    const first = await store.claimSymbol(" aaa.us ", NOW);
    assert.equal(first.ok, true);
    assert.equal(first.case.symbol, "AAA.US");
    assert.equal(first.case.passCount, 1);
    const other = await store.claimSymbol("BBB.US", NOW);
    assert.deepEqual([other.ok, other.reason], [false, "another_open"]);
    await store.closeCase({ ...first.case, status: "REJECTED", nextEligibleAt: iso(HOUR) });
    assert.equal(await store.getOpenCase(), null);
    const blocked = await store.claimSymbol("AAA.US", NOW, false);
    assert.deepEqual([blocked.ok, blocked.reason], [false, "cooldown"]);
    assert.equal((await store.closedSymbol("aaa.us", NOW)).status, "REJECTED");
    assert.equal(await store.closedSymbol("AAA.US", new Date(NOW.getTime() + 2 * HOUR)), null);
    const later = await store.claimSymbol("AAA.US", new Date(NOW.getTime() + 2 * HOUR), false);
    assert.equal(later.ok, true);
    assert.equal(later.case.passCount, 0);
  });

  it("maps cooldowns: QUALIFIED for six hours after close, others until nextEligibleAt", async () => {
    const store = createMemoryResearchStore();
    await store.closeCase({ symbol: "Q.US", status: "QUALIFIED", closedAt: iso(-HOUR) });
    await store.closeCase({ symbol: "OLDQ.US", status: "QUALIFIED", closedAt: iso(-7 * HOUR) });
    await store.closeCase({ symbol: "D.US", status: "DEFERRED", nextEligibleAt: iso(HOUR) });
    await store.closeCase({ symbol: "E.US", status: "ERROR", nextEligibleAt: iso(-HOUR) });
    const map = await store.cooldownMap(NOW);
    assert.deepEqual(
      [...map.entries()],
      [
        ["Q.US", iso(5 * HOUR)],
        ["D.US", iso(HOUR)],
      ]
    );
  });

  it("walks a checkpoint through open, shown and finished", async () => {
    const store = createMemoryResearchStore();
    assert.equal((await store.getCheckpoint()).status, "finished");
    const opened = await store.openCheckpoint({ passId: "p1", symbol: "AAA.US" });
    assert.deepEqual([opened.passId, opened.status, opened.symbol], ["p1", "open", "AAA.US"]);
    assert.equal((await store.openCheckpoint({ passId: "p2" })).passId, "p1");
    await store.noteShown({ fingerprint: "f1", tool: "t", action: "a" });
    const shown = await store.noteShown({ fingerprint: "f1", symbol: "BBB.US", state: "s" });
    assert.deepEqual(shown.shownFingerprints, ["f1"]);
    assert.deepEqual(
      [shown.symbol, shown.lastTool, shown.lastAction, shown.lastState, shown.lastSummary],
      ["BBB.US", null, null, "s", null]
    );
    const finished = await store.finishCheckpoint();
    assert.equal(finished.status, "finished");
    assert.equal(finished.passId, "p1");
    await store.setCursor({ nextSymbol: "CCC.US", checkpoint: "ignored" });
    const cursor = await store.getCursor();
    assert.equal(cursor.nextSymbol, "CCC.US");
    assert.equal(cursor.checkpoint, finished);
  });

  it("serves the freshest screen, preferring one with an open stock symbol", async () => {
    const store = createMemoryResearchStore();
    // Wednesday 10:00 UTC: US closed, XETRA open.
    const morning = new Date("2026-03-04T10:00:00.000Z");
    const at = (ms) => new Date(morning.getTime() + ms).toISOString();
    await store.saveEvidence("a", {
      operation: "screen",
      fetchedAt: at(-60_000),
      symbols: ["AAA.US"],
    });
    await store.saveEvidence("b", {
      operation: "screen",
      fetchedAt: at(-120_000),
      symbols: ["SAP.XETRA"],
    });
    await store.saveEvidence("c", { operation: "deep_dive", fetchedAt: at(0) });
    assert.deepEqual((await store.latestFreshScreen(morning)).symbols, ["SAP.XETRA"]);
    // 15:00 UTC: the US is open too, so the freshest screen wins.
    const afternoon = new Date(morning.getTime() + 5 * HOUR);
    await store.saveEvidence("a", {
      operation: "screen",
      fetchedAt: at(5 * HOUR - 60_000),
      symbols: ["AAA.US"],
    });
    await store.saveEvidence("b", {
      operation: "screen",
      fetchedAt: at(5 * HOUR - 120_000),
      symbols: ["SAP.XETRA"],
    });
    assert.deepEqual((await store.latestFreshScreen(afternoon)).symbols, ["AAA.US"]);
  });

  it("records a stored reject once and keeps the closed row", async () => {
    const store = createMemoryResearchStore();
    await store.claimSymbol("AAA.US", NOW);
    // closedSymbol reads the wall clock, so the cooldown must end after the real now.
    const doc = {
      symbol: "AAA.US",
      status: "REJECTED",
      nextEligibleAt: new Date(Date.now() + HOUR).toISOString(),
    };
    assert.equal(await store.recordStoredReject(doc), doc);
    assert.equal(await store.getOpenCase(), null);
    assert.equal(await store.recordStoredReject({ ...doc, reason: "x" }), doc);
  });
});

describe("mongo research store", () => {
  it("claims with the same case queries and reports a lost insert race", async () => {
    const duplicate = Object.assign(new Error("dup"), { code: 11000 });
    const { calls, getDb } = fakeDb({
      findOne: [null, null, { symbol: "BBB.US", status: "OPEN" }],
      insertOne: [duplicate],
    });
    const store = createMongoResearchStore({ userId: "u1", getDb });
    const claimed = await store.claimSymbol("aaa.us", NOW, false);
    assert.deepEqual(claimed, {
      ok: true,
      reason: "another_open",
      case: { symbol: "BBB.US", status: "OPEN" },
    });
    assert.deepEqual(calls[0], [
      "findOne",
      "agent_research_cases",
      { userId: "u1", status: "OPEN" },
    ]);
    assert.deepEqual(calls[1], [
      "findOne",
      "agent_research_cases",
      {
        userId: "u1",
        symbol: "AAA.US",
        status: { $in: ["DEFERRED", "REJECTED", "ERROR"] },
        nextEligibleAt: { $gt: NOW.toISOString() },
      },
    ]);
    assert.deepEqual(calls[2][1], {
      name: "agent_research_cases",
      filter: { userId: "u1", symbol: "AAA.US", status: "DEFERRED" },
      sort: { closedAt: -1 },
      limit: 1,
    });
    assert.equal(calls[3][2].passCount, 0);
    assert.equal(calls[3][2].userId, "u1");
  });

  it("builds the cooldown query and fills QUALIFIED rows from closedAt", async () => {
    const { calls, getDb } = fakeDb({
      "find.toArray": [
        [
          { symbol: "D.US", nextEligibleAt: iso(HOUR) },
          { symbol: "Q.US", closedAt: iso(-HOUR) },
        ],
      ],
    });
    const store = createMongoResearchStore({ userId: "u1", getDb });
    const map = await store.cooldownMap(NOW);
    assert.deepEqual(
      [...map.entries()],
      [
        ["D.US", iso(HOUR)],
        ["Q.US", iso(5 * HOUR)],
      ]
    );
    assert.deepEqual(calls[0][1].filter, {
      userId: "u1",
      $or: [
        {
          status: { $in: ["DEFERRED", "REJECTED", "ERROR"] },
          nextEligibleAt: { $gt: NOW.toISOString() },
        },
        { status: "QUALIFIED", closedAt: { $gt: iso(-6 * HOUR) } },
      ],
    });
  });

  it("saves cursor and checkpoint documents with the same shapes", async () => {
    const { calls, getDb } = fakeDb({
      findOne: [
        { _id: "x", userId: "u1", nextSymbol: "A.US", checkpoint: null },
        { userId: "u1", checkpoint: { status: "open", passId: "p", shownFingerprints: ["f0"] } },
      ],
    });
    const store = createMongoResearchStore({ userId: "u1", getDb });
    const cursor = await store.setCursor({ endedFingerprint: "e" });
    assert.equal("_id" in cursor, false);
    assert.equal(cursor.checkpoint.status, "finished");
    assert.deepEqual(calls[1].slice(2), [{ userId: "u1" }, { $set: cursor }, { upsert: true }]);
    const shown = await store.noteShown({ fingerprint: "f1", symbol: "B.US" });
    assert.deepEqual(shown.shownFingerprints, ["f0", "f1"]);
    assert.deepEqual(calls[3].slice(2), [
      { userId: "u1" },
      { $set: { userId: "u1", checkpoint: shown } },
      { upsert: true },
    ]);
  });

  it("bulk-writes stored rejects: drops open rows, then inserts cases and decisions", async () => {
    const { calls, getDb } = fakeDb();
    const store = createMongoResearchStore({ userId: "u1", getDb });
    await store.bulkRecordStoredRejects([{ symbol: "A.US" }, { symbol: null }], [{ id: 1 }]);
    assert.deepEqual(
      calls.map((call) => call.slice(0, 3)),
      [
        [
          "deleteMany",
          "agent_research_cases",
          { userId: "u1", symbol: { $in: ["A.US"] }, status: "OPEN" },
        ],
        [
          "insertMany",
          "agent_research_cases",
          [
            { symbol: "A.US", userId: "u1" },
            { symbol: null, userId: "u1" },
          ],
        ],
        // Every decision carries a shadow composite; no symbol means no snapshot read and null.
        [
          "insertMany",
          "agent_research_decisions",
          [{ id: 1, shadow: { composite: null }, userId: "u1" }],
        ],
      ]
    );
    assert.deepEqual(calls[1][3], { ordered: false });
  });
});
