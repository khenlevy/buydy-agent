import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  seatEvictionReason,
  shouldEvictStaleSeat,
  shouldEvictUnplaceableBuy,
} from "../../src/buyEviction.js";
import { recordOpenMarketBuy } from "../../src/openMarketCycle.js";
import { readPicks, writePicks } from "../../src/picksFile.js";
import { rankSlate } from "../../src/persist/slateAndBook.js";

describe("shouldEvictUnplaceableBuy", () => {
  it("keeps a placed buy, a gateway outage, and a transient lot lookup failure", () => {
    assert.equal(
      shouldEvictUnplaceableBuy({ symbol: "A.US", placed: true, reason: "placed" }),
      false
    );
    assert.equal(
      shouldEvictUnplaceableBuy({ symbol: "A.US", placed: false, reason: "gateway_503" }),
      false
    );
    assert.equal(
      shouldEvictUnplaceableBuy({ symbol: "A.US", placed: false, reason: "placement_disabled" }),
      false
    );
    assert.equal(
      shouldEvictUnplaceableBuy({
        symbol: "A.US",
        placed: false,
        reason: "lot_size_unknown",
        reasons: ["ibkr_contract_lookup_error"],
      }),
      false
    );
    assert.equal(
      shouldEvictUnplaceableBuy({
        symbol: "A.US",
        placed: false,
        reason: "lot_size_unknown",
        reasons: ["ibkr_lot_rules_unavailable"],
      }),
      false
    );
  });

  it("drops a broker refusal, no-match contract, lot budget breach, and missing ISIN", () => {
    assert.equal(
      shouldEvictUnplaceableBuy({
        symbol: "A.US",
        placed: false,
        reason: "ibkr_order_warning_refused",
      }),
      true
    );
    assert.equal(
      shouldEvictUnplaceableBuy({
        symbol: "WUNI34.SA",
        placed: false,
        reason: "lot_size_unknown",
        reasons: ["ibkr_contract_no_match"],
      }),
      true
    );
    assert.equal(
      shouldEvictUnplaceableBuy({
        symbol: "1099.HK",
        placed: false,
        reason: "EXCEEDS_LOT_BUDGET",
        reasons: ["skip_below_broker_minimum"],
      }),
      true
    );
    assert.equal(
      shouldEvictUnplaceableBuy({
        symbol: "A.US",
        placed: false,
        reason: "risk_gate",
        reasons: ["isin_unresolved"],
      }),
      true
    );
    assert.equal(
      shouldEvictUnplaceableBuy({
        symbol: "A.US",
        placed: false,
        reason: "risk_gate",
        reasons: ["liquidity_unknown"],
      }),
      false
    );
  });

  it("prevents rankSlate from resurrecting evicted symbols from prev.opportunities", () => {
    const slate = rankSlate({
      toolCalls: [],
      closedCase: null,
      savedPicks: [],
      prev: {
        opportunities: [
          { symbol: "0QIU.LSE", type: "stock", score: 90, signs: { ValuationDCF_Upside: 1.1 } },
          { symbol: "WAF.AU", type: "stock", score: 85, signs: { ValuationDCF_Upside: 1.3 } },
        ],
      },
      occupiedSymbolSet: new Set(),
      orderAttempts: [
        {
          symbol: "0QIU.LSE",
          placed: false,
          reason: "lot_size_unknown",
          reasons: ["ibkr_contract_no_match"],
        },
      ],
    });
    assert.equal(
      slate.opportunities.some((row) => row.symbol === "0QIU.LSE"),
      false
    );
  });
});

describe("shouldEvictStaleSeat", () => {
  const refused = (reason, reasons) => ({ symbol: "A.US", placed: false, reason, reasons });

  it("drops a seat whose fresh DCF is present and fails the bar", () => {
    assert.equal(shouldEvictStaleSeat(refused("quality_bar", ["dcf_upside_below_bar"])), true);
    assert.equal(shouldEvictStaleSeat(refused("quality_bar", ["dcf_quality_below_bar"])), true);
    assert.equal(
      seatEvictionReason(refused("quality_bar", ["dcf_upside_below_bar"])),
      "stale_seat_evicted"
    );
  });

  it("keeps a seat whose bar is missed only by missing readings", () => {
    assert.equal(shouldEvictStaleSeat(refused("quality_bar", [])), false);
    assert.equal(shouldEvictStaleSeat(refused("quality_bar", undefined)), false);
  });

  it("drops a seat whose fair value no longer supports a plan, and keeps the other gaps", () => {
    const plan = (gap) => shouldEvictStaleSeat(refused("trade_plan_unavailable", [gap]));
    assert.equal(plan("target_not_above_stop"), true);
    assert.equal(plan("missing_fair_value"), true);
    assert.equal(plan("missing_atr"), false);
    assert.equal(plan("missing_entry"), false);
  });

  it("never drops a placed buy", () => {
    const placed = { ...refused("quality_bar", ["dcf_upside_below_bar"]), placed: true };
    assert.equal(seatEvictionReason(placed), null);
  });
});

describe("recordOpenMarketBuy", () => {
  it("takes a stale seat off the saved bank and audits why", async () => {
    const prevDir = process.env.AGENT_AUDIT_LOG_DIR;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seat-evict-"));
    process.env.AGENT_AUDIT_LOG_DIR = dir;
    try {
      writePicks([{ symbol: "TELIA1.HE" }, { symbol: "NEXT.US" }]);
      const audits = [];
      const deps = {
        orderAttempts: [],
        audit: (row) => audits.push(row),
        syncBookPositions: async () => {},
      };
      const refusal = { symbol: "TELIA1.HE", placed: false, reason: "quality_bar" };
      await recordOpenMarketBuy(deps, { ...refusal, reasons: [] });
      assert.equal(readPicks().opportunities.length, 2);
      await recordOpenMarketBuy(deps, { ...refusal, reasons: ["dcf_upside_below_bar"] });
      assert.deepEqual(
        readPicks().opportunities.map((row) => row.symbol),
        ["NEXT.US"]
      );
      const evicted = audits.filter((row) => row.kind === "seat_evicted");
      assert.deepEqual(evicted, [
        {
          kind: "seat_evicted",
          reason: "stale_seat_evicted",
          symbol: "TELIA1.HE",
          refusal: "quality_bar",
          reasons: ["dcf_upside_below_bar"],
        },
      ]);
    } finally {
      if (prevDir == null) delete process.env.AGENT_AUDIT_LOG_DIR;
      else process.env.AGENT_AUDIT_LOG_DIR = prevDir;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
