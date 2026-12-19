import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { buyBarPreGate } from "@buydy/se-agent-gateway";
import { floorToBrokerLot, minimumOrderExceedsSeat } from "../../src/decisions/boardLot.js";
import { buyGate } from "../../src/decisions/evaluateEntryDecision.js";
import { claimBuyIntent } from "../../src/decisions/orderIntent.js";
import {
  activeSaleCooldown,
  cooldownUntilFromSale,
  POST_SALE_COOLDOWN_MS,
  recordPostSaleCooldown,
} from "../../src/decisions/postSaleCooldown.js";

const NOW = new Date("2026-06-15T15:00:00.000Z");

function clearingCandidate(extra = {}) {
  return {
    symbol: "AAA.US",
    dcfQuality: "HIGH",
    upsidePct: 0.58,
    metrics: {
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.2,
        cfoToNetIncome: 1.1,
        fcfConversion: 0.8,
      },
    },
    ...extra,
  };
}

describe("post-sale cooldown", () => {
  it("waits 120 hours and blocks the buy gate and the pre-gate", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-cooldown-"));
    const saved = [];
    const until = cooldownUntilFromSale(NOW);
    assert.equal(until.getTime() - NOW.getTime(), POST_SALE_COOLDOWN_MS);
    await recordPostSaleCooldown({
      symbol: "aaa.us",
      soldAt: NOW,
      exitReason: "entry_edge_halved",
      dir,
      getDb: async () => ({
        collection() {
          return {
            updateOne: async (_filter, update) => {
              saved.push(update.$set);
            },
          };
        },
      }),
    });
    const active = activeSaleCooldown("AAA.US", new Date(NOW.getTime() + 60_000), { dir });
    assert.equal(active.exitReason, "entry_edge_halved");
    assert.equal(active.cooldownUntil, until.toISOString());
    assert.equal(saved[0].exitReason, "entry_edge_halved");
    assert.equal(
      activeSaleCooldown("AAA.US", new Date(until.getTime() + 1000), { dir }),
      null
    );

    const blocked = buyGate({
      candidate: clearingCandidate({ cooldownUntil: active.cooldownUntil }),
      now: NOW,
    });
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.reasons.includes("POST_SALE_COOLDOWN"));

    const open = buyGate({ candidate: clearingCandidate(), now: NOW });
    assert.equal(open.allowed, true);

    const pre = buyBarPreGate(
      { symbol: "AAA.US", cooldownUntil: active.cooldownUntil },
      NOW
    );
    assert.equal(pre.admit, false);
    assert.equal(pre.reason, "POST_SALE_COOLDOWN");
    const expired = buyBarPreGate(
      { symbol: "AAA.US", cooldownUntil: "2000-01-01T00:00:00.000Z" },
      NOW
    );
    assert.notEqual(expired.reason, "POST_SALE_COOLDOWN");
  });
});

describe("buy intent lock", () => {
  it("blocks a second buy for the same symbol and trading day until the 15 minute lock expires", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-intent-"));
    const keys = [];
    const db = {
      collection() {
        return {
          deleteMany: async (filter) => {
            for (let index = keys.length - 1; index >= 0; index -= 1) {
              const row = keys[index];
              if (row.key === filter.key && row.expiresAt <= filter.expiresAt.$lte) {
                keys.splice(index, 1);
              }
            }
          },
          findOne: async (filter) => keys.find((row) => row.key === filter.key) || null,
          insertOne: async (doc) => {
            if (keys.some((row) => row.key === doc.key)) {
              const error = new Error("duplicate");
              error.code = 11000;
              throw error;
            }
            keys.push(doc);
          },
        };
      },
    };
    const getDb = async () => db;
    const first = await claimBuyIntent("AAPL.US", NOW, { dir, getDb });
    const second = await claimBuyIntent("AAPL.US", new Date(NOW.getTime() + 60_000), {
      dir,
      getDb,
    });
    const later = await claimBuyIntent("AAPL.US", new Date(NOW.getTime() + 16 * 60 * 1000), {
      dir,
      getDb,
    });
    assert.equal(first.ok, true);
    assert.equal(second.ok, false);
    assert.equal(second.reason, "ORDER_INTENT_LOCKED");
    assert.equal(later.ok, true);
    assert.equal(keys.length, 1);
  });
});

describe("board lots come only from the broker's contract rules", () => {
  // Lot sizes as IBKR's info-and-rules reports them (sizeIncrement / sizeMin), per stock.
  const LOTS = {
    "0700.HK": { lotSize: 100, minSize: 100 }, // Tencent
    "0005.HK": { lotSize: 400, minSize: 400 }, // HSBC: HK lots vary by stock
    "1299.HK": { lotSize: 200, minSize: 200 }, // AIA
    "600519.SHG": { lotSize: 100, minSize: 100 }, // China A-share
    "000001.SHE": { lotSize: 100, minSize: 100 },
    "AAPL.US": { lotSize: 1, minSize: 1 },
    "7203.TSE": { lotSize: 100, minSize: 100 },
  };
  const broker = { getContractLot: async (s) => LOTS[s] || null };

  it("rounds down to each stock's own lot", async () => {
    assert.equal((await floorToBrokerLot(broker, "0700.HK", 250)).quantity, 200);
    assert.equal((await floorToBrokerLot(broker, "0005.HK", 1000)).quantity, 800);
    assert.equal((await floorToBrokerLot(broker, "1299.HK", 450)).quantity, 400);
    assert.equal((await floorToBrokerLot(broker, "600519.SHG", 250)).quantity, 200);
    assert.equal((await floorToBrokerLot(broker, "000001.SHE", 99)).reason, "EXCEEDS_LOT_BUDGET");
    assert.equal((await floorToBrokerLot(broker, "AAPL.US", 10.9)).quantity, 10);
    assert.equal((await floorToBrokerLot(broker, "7203.TSE", 50)).reason, "EXCEEDS_LOT_BUDGET");
  });

  it("flags a share or a board lot that costs more than the seat", () => {
    assert.equal(minimumOrderExceedsSeat({ priceUsd: 2000, lotShares: 1, seatUsd: 150 }), true);
    assert.equal(minimumOrderExceedsSeat({ priceUsd: 5, lotShares: 2000, seatUsd: 150 }), true);
    assert.equal(minimumOrderExceedsSeat({ priceUsd: 5, lotShares: 1, seatUsd: 150 }), false);
    assert.equal(minimumOrderExceedsSeat({ priceUsd: 5, seatUsd: 150 }), false);
  });

  it("refuses when the broker has no lot for the stock, never guessing", async () => {
    assert.equal((await floorToBrokerLot(broker, "VOD.LSE", 10)).reason, "lot_size_unknown");
    assert.equal((await floorToBrokerLot({}, "AAPL.US", 10)).reason, "lot_size_unknown");
    assert.equal((await floorToBrokerLot(null, "AAPL.US", 10)).quantity, 0);
  });

  it("handles fractional steps (Bybit qtyStep) without float noise", async () => {
    const bybit = { getContractLot: async () => ({ lotSize: 0.001, minSize: 0.001 }) };
    assert.equal((await floorToBrokerLot(bybit, "BTC.BYBIT", 0.0379)).quantity, 0.037);
  });
});
