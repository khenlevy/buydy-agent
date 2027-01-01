import assert from "node:assert/strict";
import { test } from "node:test";
import { SNAPSHOT_RANKED_PATHS, metricPathOfSignId } from "@buydy/iso-business-types";
import { STOCK_SIGN_IDS } from "../../src/journal/slate/slateSignIds.js";
import {
  readShadowComposites,
  seatChanges,
  withShadowComposite,
} from "../../src/shadow/compositeShadow.js";

/** A db stub whose metrics_snapshots rows are already sorted newest first. */
function dbWith(rows, { fail = false } = {}) {
  return {
    collection(name) {
      assert.equal(name, "metrics_snapshots");
      return {
        find: (filter) => ({
          sort: () => ({
            limit: () => ({
              toArray: async () => {
                if (fail) throw new Error("socket closed");
                return rows.filter((r) => filter.symbol.$in.includes(r.symbol));
              },
            }),
          }),
        }),
      };
    },
  };
}

test("the daily snapshot keeps every slate sign id", () => {
  const missing = STOCK_SIGN_IDS.map(metricPathOfSignId).filter(
    (path) => !SNAPSHOT_RANKED_PATHS.includes(path)
  );
  assert.deepEqual(missing, []);
});

test("reads the newest snapshot composite per symbol, null without one", async () => {
  const db = dbWith([
    {
      symbol: "FME.XETRA",
      date: "2026-12-18",
      composite: { score: 61.2, set: "general", groups: { value: 0.7 }, reason: null },
      dcf: { upside: 1.49 },
      pick: { score: 0.12, coverage: 0.9, version: "backtest-2027-01-v1" },
      rankModels: { version: "v1", coverage: 0.9, trees: { score: 0.1, rank: 0.98 } },
    },
    { symbol: "FME.XETRA", date: "2026-12-17", composite: { score: 40 } },
  ]);
  const out = await readShadowComposites(db, ["fme.xetra", "DNO.OL", ""]);
  assert.deepEqual([...out.keys()], ["FME.XETRA", "DNO.OL"]);
  assert.deepEqual(out.get("FME.XETRA"), {
    date: "2026-12-18",
    score: 61.2,
    set: "general",
    groups: { value: 0.7 },
    reason: null,
    dcfUpside: 1.49,
    pick: { score: 0.12, coverage: 0.9, version: "backtest-2027-01-v1" },
    rankModels: { version: "v1", coverage: 0.9, trees: { score: 0.1, rank: 0.98 } },
  });
  assert.equal(out.get("DNO.OL"), null);
});

test("a failed read leaves every composite null and does not throw", async () => {
  const out = await readShadowComposites(dbWith([], { fail: true }), ["A.US"]);
  assert.equal(out.get("A.US"), null);
  assert.equal((await readShadowComposites(null, ["A.US"])).get("A.US"), null);
});

test("shadow fields go beside the record without touching it", () => {
  const doc = { symbol: "a.us", decision: "WATCH" };
  const [out] = withShadowComposite([doc], new Map([["A.US", { score: 55 }]]));
  assert.deepEqual(out, {
    symbol: "a.us",
    decision: "WATCH",
    shadow: { composite: { score: 55 } },
  });
  assert.equal(doc.shadow, undefined);
});

test("seat changes name who took and who lost a seat", () => {
  const changes = seatChanges(
    [{ symbol: "A.US" }, { symbol: "B.US" }],
    [{ symbol: "b.us" }, { symbol: "C.US" }]
  );
  assert.deepEqual(changes, [
    { symbol: "C.US", change: "seated" },
    { symbol: "A.US", change: "unseated" },
  ]);
  assert.deepEqual(seatChanges([{ symbol: "A.US" }], [{ symbol: "A.US" }]), []);
});
