import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pointsInRange, rememberNav, windowChange } from "../../src/navSeries.js";

test("nav series keeps one reading per value each day and measures the window", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nav-"));
  rememberNav(dir, { netLiquidationUsd: 100 }, "2026-01-02T12:00:00.000Z");
  rememberNav(dir, { netLiquidationUsd: 100 }, "2026-01-02T18:00:00.000Z");
  rememberNav(dir, { netLiquidationUsd: 110 }, "2026-02-01T12:00:00.000Z");
  const ytd = pointsInRange(
    JSON.parse(fs.readFileSync(path.join(dir, "nav.json"), "utf8")).points,
    "ytd",
    new Date("2026-02-14T00:00:00.000Z")
  );
  assert.equal(ytd.length, 2);
  assert.equal(windowChange(ytd), 0.1);
  assert.equal(pointsInRange(ytd, "1w", new Date("2026-02-14T00:00:00.000Z")).length, 1);
});
