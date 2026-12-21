import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  SEAT_SHADOW_FILE,
  recordSeatChangeShadow,
  seatShadowLines,
} from "../../src/seatChangeShadow.js";

const before = [{ symbol: "A.US", score: 50, signs: { ValuationDCF_Upside: 0.8 } }];
const after = [{ symbol: "B.US", score: 61, signs: { ValuationDCF_Upside: 1.2 } }];

test("one line per seat change with the composite beside it", () => {
  const lines = seatShadowLines(
    [
      { symbol: "B.US", change: "seated" },
      { symbol: "A.US", change: "unseated" },
    ],
    {
      before,
      after,
      composites: new Map([["B.US", { score: 70 }]]),
      at: "2026-12-18T00:00:00.000Z",
    }
  ).map((line) => JSON.parse(line));
  assert.deepEqual(lines[0], {
    at: "2026-12-18T00:00:00.000Z",
    symbol: "B.US",
    change: "seated",
    dcfUpside: 1.2,
    score: 61,
    composite: { score: 70 },
  });
  assert.equal(lines[1].change, "unseated");
  assert.equal(lines[1].composite, null);
});

test("appends to the board's folder, and writes nothing when no seat changed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seat-shadow-"));
  try {
    const written = await recordSeatChangeShadow({ before, after, dir, readComposites: async (symbols) => new Map(symbols.map((s) => [s, null])) });
    assert.equal(written, 2);
    assert.equal(
      fs.readFileSync(path.join(dir, SEAT_SHADOW_FILE), "utf8").trim().split("\n").length,
      2
    );
    assert.equal(
      await recordSeatChangeShadow({ before, after: before, dir, readComposites: async (symbols) => new Map(symbols.map((s) => [s, null])) }),
      0
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a failure is swallowed so the board write never fails", async () => {
  const written = await recordSeatChangeShadow({
    before,
    after,
    dir: "/nonexistent/dir/for/test",
    readComposites: async (symbols) => new Map(symbols.map((s) => [s, null])),
  });
  assert.equal(written, 0);
});
