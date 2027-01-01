import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createHoldingShadow,
  recordHoldingCheck,
  recordRotationCheck,
  scoreDueOutcomes,
  shadowModes,
} from "../../src/holdingShadow/holdingShadow.js";
import {
  readHoldingShadow,
  writeHoldingShadow,
} from "../../src/holdingShadow/holdingShadowFile.js";

const NOW = new Date("2026-06-15T15:00:00.000Z");
const SETTINGS = {
  trailingExit: "shadow",
  stagnationRotation: "shadow",
  trailActivatePct: 12,
  trailAtrMult: 1.5,
  stagnationTradingDays: 20,
  stagnationMaxGainPct: 2.5,
  rotationCostPct: 0.8,
  rotationMarginPct: 2,
  rotationMinHoldDays: 5,
  rotationMaxPerWeek: 2,
};

function empty() {
  return { holdings: {}, entries: [], summary: {} };
}

function hold(symbol, readings, extra = {}) {
  return { symbol, action: "HOLD", reasons: ["thesis_intact"], readings, ...extra };
}

const LAGGARD = {
  price: 100,
  entryPrice: 100,
  stop: 90,
  target: 140,
  atr: 3,
  priceChange1M: -0.12,
  priceChange3M: -0.2,
  daysHeld: 40,
};
const LEADER = {
  price: 50,
  entryPrice: 50,
  stop: 46,
  target: 80,
  atr: 1.5,
  priceChange1M: 0.14,
  priceChange3M: 0.25,
  daysHeld: 0,
};

describe("holding shadow", () => {
  it("is on unless both switches are off", () => {
    assert.deepEqual(shadowModes({}), { rotation: true, trail: true });
    assert.deepEqual(shadowModes({ stagnationRotation: "off", trailingExit: "enforce" }), {
      rotation: false,
      trail: true,
    });
  });

  it("scores a holding, keeps its high-water mark, and resets it for a new position", () => {
    const shadow = empty();
    recordHoldingCheck(shadow, hold("A.US", { ...LAGGARD, price: 110 }), {
      settings: SETTINGS,
      now: NOW,
    });
    recordHoldingCheck(shadow, hold("A.US", { ...LAGGARD, price: 104 }), {
      settings: SETTINGS,
      now: NOW,
    });
    assert.equal(shadow.holdings["A.US"].highWater, 110);
    assert.ok(shadow.holdings["A.US"].edge.edgePct < 0);
    recordHoldingCheck(shadow, hold("A.US", { ...LAGGARD, entryPrice: 80, price: 81 }), {
      settings: SETTINGS,
      now: NOW,
    });
    assert.equal(shadow.holdings["A.US"].highWater, 81);
  });

  it("logs a trailing-exit disagreement once per position", () => {
    const shadow = empty();
    const winner = {
      price: 118,
      entryPrice: 100,
      stop: 102,
      target: 125,
      atr: 2,
      priceChange1M: 0.08,
      priceChange3M: 0.15,
      daysHeld: 30,
    };
    const sell = {
      symbol: "W.US",
      action: "SELL",
      reasons: ["upside_below_maintenance_floor"],
      readings: winner,
    };
    const first = recordHoldingCheck(shadow, sell, { settings: SETTINGS, now: NOW });
    recordHoldingCheck(shadow, sell, { settings: SETTINGS, now: NOW });
    assert.equal(first.trail.verdict, "would_hold");
    assert.equal(shadow.entries.length, 1);
    assert.equal(shadow.entries[0].kind, "trail_hold");
    assert.equal(shadow.entries[0].id, "trail_hold:W.US:100");
  });

  it("logs a winner the live rule kept, once per position", () => {
    const shadow = empty();
    const kept = { ...hold("K.US", LEADER), skippedExitReasons: ["entry_edge_halved"] };
    recordHoldingCheck(shadow, kept, { settings: SETTINGS, now: NOW });
    recordHoldingCheck(shadow, kept, { settings: SETTINGS, now: NOW });
    const entries = shadow.entries.filter((row) => row.kind === "winner_kept");
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0].reasons, ["entry_edge_halved"]);
  });

  it("stores a holding the code is selling without a score", () => {
    const shadow = empty();
    recordHoldingCheck(
      shadow,
      { symbol: "X.US", action: "SELL", reasons: ["entry_bar_lost"], readings: LEADER },
      { settings: SETTINGS, now: NOW }
    );
    const { edge } = shadow.holdings["X.US"];
    assert.equal(edge.edgePct, null);
    assert.equal(edge.gap, "thesis_exit");
    assert.ok(edge.trend > 0);
  });

  it("would rotate the weakest sellable holding out for a stronger capacity-blocked seat", () => {
    const shadow = empty();
    recordHoldingCheck(shadow, hold("LAG.US", LAGGARD), { settings: SETTINGS, now: NOW });
    recordHoldingCheck(
      shadow,
      hold("OK.US", { ...LAGGARD, priceChange1M: 0.03, priceChange3M: 0.05 }),
      {
        settings: SETTINGS,
        now: NOW,
      }
    );
    const buyRes = {
      symbol: "LEAD.US",
      placed: false,
      reason: "max_open_positions_exceeded",
      bankRank: 2,
      readings: LEADER,
    };
    const verdict = recordRotationCheck(shadow, buyRes, {
      settings: SETTINGS,
      now: NOW,
      isOpen: () => true,
    });
    assert.equal(verdict.action, "ROTATE", JSON.stringify(verdict));
    assert.equal(verdict.out, "LAG.US");
    const entry = shadow.entries.find((row) => row.kind === "rotate");
    assert.equal(entry.symbol, "LAG.US");
    assert.deepEqual(entry.other, { symbol: "LEAD.US", price: 50 });

    // A closed venue, or a holding ranked above the candidate on the bank, is never sold for it.
    const closed = recordRotationCheck(empty(), buyRes, { settings: SETTINGS, now: NOW });
    assert.equal(closed.reason, "no_eligible_holding");
    const ranked = recordRotationCheck(shadow, buyRes, {
      settings: SETTINGS,
      now: NOW,
      isOpen: () => true,
      ranks: new Map([
        ["LAG.US", 1],
        ["OK.US", 1],
      ]),
    });
    assert.equal(ranked.reason, "no_eligible_holding");
    assert.equal(ranked.blocked.ranks_above_candidate, 2);
  });

  it("ignores refusals that a sale could not clear", () => {
    const verdict = recordRotationCheck(
      empty(),
      { symbol: "X.US", reason: "quality_bar", readings: LEADER },
      { settings: SETTINGS, now: NOW }
    );
    assert.equal(verdict, null);
  });

  it("logs each sale the code sends and scores it when its horizon passes", async () => {
    const shadow = empty();
    const sold = {
      symbol: "S.HK",
      action: "SELL",
      placed: true,
      reasons: ["entry_bar_lost"],
      readings: { ...LAGGARD, price: 0.5, entryPrice: 0.45, stop: 0.4, target: 0.7, atr: 0.01 },
    };
    const then = new Date("2026-05-01T08:00:00.000Z");
    recordHoldingCheck(shadow, sold, { settings: SETTINGS, now: then });
    recordHoldingCheck(shadow, sold, { settings: SETTINGS, now: then });
    recordHoldingCheck(shadow, { ...sold, placed: false }, { settings: SETTINGS, now: then });
    assert.equal(shadow.entries.filter((row) => row.kind === "sell").length, 1);
    let asked = null;
    const filled = await scoreDueOutcomes(shadow, {
      now: NOW,
      settings: SETTINGS,
      fetchPrices: async (symbols) => {
        asked = symbols;
        return { "S.HK": 0.6 };
      },
    });
    assert.deepEqual(asked, ["S.HK"]);
    assert.equal(filled, 2);
    const sale = shadow.entries.find((row) => row.kind === "sell");
    assert.equal(sale.reason, "entry_bar_lost");
    assert.deepEqual(sale.outcomes, { 10: 20, 20: 20 });
  });

  it("marks a horizon unpriced after repeated misses", async () => {
    const shadow = empty();
    shadow.entries.push({
      id: "sell:Z",
      kind: "sell",
      at: "2026-05-01T08:00:00.000Z",
      symbol: "Z.HK",
      price: 1,
      outcomes: {},
    });
    for (let i = 0; i < 5; i += 1) {
      await scoreDueOutcomes(shadow, { now: NOW, fetchPrices: async () => ({}) });
    }
    assert.equal(shadow.entries[0].outcomes[10], "unpriced");
  });
});

describe("holding shadow hooks", () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "holding-shadow-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("writes the ledger, prunes old holdings, scores due calls, and summarizes", async () => {
    writeHoldingShadow(
      {
        ...empty(),
        holdings: { "OLD.US": { symbol: "OLD.US", checkedAt: "2026-06-01T00:00:00.000Z" } },
        entries: [
          {
            id: "sell:S",
            kind: "sell",
            at: "2026-05-01T08:00:00.000Z",
            symbol: "S.US",
            price: 50,
            reason: "stop_loss_breached",
            outcomes: {},
          },
        ],
      },
      dir
    );
    const audits = [];
    const shadow = createHoldingShadow({
      settings: SETTINGS,
      dir,
      audit: (row) => audits.push(row),
      clock: () => NOW,
      dataProvider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "S.US",
              metrics: { valuationDCF: { fairValue: 110, currentPrice: 55, upsidePct: 1 } },
            },
          ],
        }),
      },
    });
    shadow.onHoldingChecked(hold("A.US", LAGGARD));
    const settled = await shadow.settle();
    assert.equal(settled.filled, 2);
    const file = readHoldingShadow(dir);
    assert.deepEqual(Object.keys(file.holdings), ["A.US"]);
    assert.deepEqual(file.entries[0].outcomes, { 10: 10, 20: 10 });
    assert.deepEqual(file.summary["sell:stop_loss_breached"]["10d"], {
      n: 1,
      scored: 1,
      meanPct: 10,
      winRate: 1,
    });
    assert.ok(audits.some((row) => row.event === "scored"));
    assert.ok(audits.every((row) => row.kind === "holding_shadow" && row.event !== "failed"));
  });

  it("does nothing when both switches are off", async () => {
    const shadow = createHoldingShadow({
      settings: { trailingExit: "off", stagnationRotation: "off" },
      dir,
    });
    assert.equal(shadow.onHoldingChecked(hold("A.US", LAGGARD)), null);
    assert.equal(await shadow.settle(), null);
    assert.equal(fs.existsSync(path.join(dir, "holding-shadow.json")), false);
  });
});
