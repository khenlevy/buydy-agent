import assert from "node:assert/strict";
import test from "node:test";
import { screenReuseFloor } from "../../src/research/controller/screenCursor.js";
import { unbuyableNow } from "../../src/research/case/walk/screenWalk.js";
import { storedBarMissing } from "../../src/agentLoop/autoResearchStep.js";

const minutesBack = (now) => (now.getTime() - screenReuseFloor(now).getTime()) / 60_000;

test("a new pass reuses screens from the last 30 minutes when no market opened", () => {
  assert.equal(minutesBack(new Date("2026-12-16T16:15:00Z")), 30);
});

test("a screen from before a market opened is not reused", () => {
  // New York opens at 14:30Z.
  assert.ok(minutesBack(new Date("2026-12-16T14:31:00Z")) < 5);
  assert.equal(minutesBack(new Date("2026-12-16T14:41:00Z")), 10);
});

test("lines IBKR does not list are never researched", () => {
  const unbuyable = unbuyableNow(new Date("2026-12-31T09:00:00Z"));
  assert.equal(unbuyable("0GBU.LSE"), true);
  assert.equal(unbuyable("ITH.LSE"), false);
});

test("a stock without the readings the buy bar needs is deferred by code", () => {
  const run = { pass: {} };
  const at = new Date().toISOString();
  const machine = (findings, step = "filings") => ({ symbol: "SBEN.TA", step, findings });
  const missing = { dcf: { value: null, quality: null, status: "NOT_AVAILABLE" } };
  const close = storedBarMissing(run, machine(missing));
  assert.equal(close.input.outcome, "DEFERRED");
  assert.match(close.input.reason, /DCF quality is missing/);
  // Before the dive, without dive readings, for a fund, and in a readiness pass: not this rule.
  assert.equal(storedBarMissing(run, machine(missing, "deep_dive")), null);
  assert.equal(storedBarMissing(run, machine({})), null);
  assert.equal(storedBarMissing(run, machine({ ...missing, etf: { label: null } })), null);
  assert.equal(storedBarMissing({ pass: { readinessSymbol: "SBEN.TA" } }, machine(missing)), null);
  // A stored failure is a reject, not a deferral.
  const low = { dcf: { value: 0.1, quality: "HIGH", observedAt: at } };
  assert.equal(storedBarMissing(run, machine(low)), null);
});
