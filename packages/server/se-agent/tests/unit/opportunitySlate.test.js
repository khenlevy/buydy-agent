import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  caseToOpportunity,
  formatOpportunityThesis,
  keepBestOpportunities,
  scoreOpportunity,
  seatCase,
} from "../../src/journal/opportunitySlate.js";

const OPEN = new Date("2026-11-18T16:00:00.000Z");
const FRESH = "2026-11-17T00:00:00.000Z";
const DUEL_IDS = [
  "ValuationDCF_Upside",
  "ValuationLynch_Upside",
  "EvToEbitdaCurrent",
  "NetDebtToEBITDACurrent",
  "DebtToEquityCurrent",
  "PriceToEarningsCurrent",
];

function stock(symbol, pct, overrides = {}) {
  const signs = {
    ValuationDCF_Upside: 0.6,
    CashROECurrent: 0.2,
    CfoToNetIncomeCurrent: 1,
    FCFConversionCurrent: 0.8,
  };
  for (const id of DUEL_IDS) signs[`industry:${id}`] = pct;
  return {
    symbol,
    type: "stock",
    dcfQuality: "HIGH",
    sector: "Technology",
    industry: "Software",
    signs,
    cashQuality: {
      quality: "HIGH",
      cashRoe: 0.2,
      cfoToNetIncome: 1,
      fcfConversion: 0.8,
    },
    metricsAsOf: FRESH,
    updatedAt: OPEN.toISOString(),
    ...overrides,
  };
}

function fund(symbol, label, level) {
  const vector = Array.from({ length: 8 }, () => level);
  return {
    symbol,
    type: "etf",
    etfLabel: label,
    etfDuelVector: vector,
    signs: { SORTINO_RATIO: level },
    metricsAsOf: FRESH,
    updatedAt: OPEN.toISOString(),
  };
}

function keep(existing, incoming, options = {}) {
  return keepBestOpportunities(existing, incoming, OPEN.toISOString(), {
    now: OPEN,
    ...options,
  });
}

describe("formatOpportunityThesis", () => {
  it("cites stored stock readings and the buy bar", () => {
    const text = formatOpportunityThesis({
      ...stock("AAA.US", 0.5),
      oneLiner: "Thesis: old. Strong moat. Gaps: none",
    });
    assert.equal(
      text,
      "Thesis: DCF HIGH +60% · CashROE +20% · CFO/NI 1x · FCFConv 0.8x · Buy bar CLEARS. Strong moat."
    );
  });

  it("cites ETF readings and drops a bare qualified note", () => {
    const text = formatOpportunityThesis({
      type: "etf",
      etfLabel: "dividend",
      oneLiner: "Qualified",
      signs: {
        etfExpenseRatio: 0.0035,
        dividendYield: 0.031,
        etfReturn1Y: -0.05,
      },
    });
    assert.equal(text, "Thesis: ETF (dividend) · ER 0.35% · Yield +3.1% · 1Y -5% · Watch only.");
  });

  it("returns empty for a missing row", () => {
    assert.equal(formatOpportunityThesis(null), "");
  });
});

describe("scoreOpportunity", () => {
  it("adds the buy bar, HIGH DCF, positive upside, and reachable filing", () => {
    const row = { ...stock("AAA.US", 0.5), filing: "reachable" };
    const readings = Object.keys(row.signs).length;
    assert.equal(scoreOpportunity(row), readings + 10 + 2 + 1 + 1);
  });

  it("does not score raw levels across groups", () => {
    const row = {
      symbol: "A",
      sector: "Energy",
      signs: { PriceToEarningsCurrent: 5 },
    };
    const other = {
      symbol: "B",
      sector: "Technology",
      signs: { PriceToEarningsCurrent: 50 },
    };
    assert.equal(scoreOpportunity(row, [other]), 1);
  });
});

describe("keepBestOpportunities", () => {
  it("graduates held names and removes a rejected seat", () => {
    const result = keep(
      [stock("AAA.US", 0.5), stock("BBB.US", 0.5)],
      [{ symbol: "bbb.us", status: "REJECTED" }],
      { heldSymbols: ["aaa.us"] }
    );
    assert.deepEqual(result.opportunities, []);
    assert.deepEqual(result.dropped, [
      { symbol: "AAA.US", reason: "Graduated to open positions." },
      { symbol: "BBB.US", reason: "Removed." },
    ]);
  });

  it("ranks seated names by conviction, not the duel margin", () => {
    const seated = (symbol, upside, score, reason) => {
      const row = stock(symbol, 0.5);
      row.signs = { ...row.signs, ValuationDCF_Upside: upside };
      row.upsidePct = upside;
      row.score = score;
      row.reason = reason;
      row.compared = [];
      return row;
    };
    const low = seated("LOW.US", 0.6, 9, "LOW.US beats weakest seat OLD.US 4-0.");
    const high = seated(
      "HIGH.US",
      3,
      0,
      "HIGH.US takes the seat from CLOSED.AU because that exchange is closed."
    );
    const { opportunities } = keep([low, high], []);
    assert.ok(opportunities[0].conviction > opportunities[1].conviction);
    assert.deepEqual(
      opportunities.map((row) => row.symbol),
      ["HIGH.US", "LOW.US"]
    );
  });

  it("keeps a universe percentile when the raw sign cap is full", () => {
    const signs = {
      ValuationDCF_Upside: 0.6,
      CashROECurrent: 0.2,
      CfoToNetIncomeCurrent: 1,
      FCFConversionCurrent: 0.8,
      "universe:PriceToEarningsCurrent": 0.91,
      "sector:PriceToEarningsCurrent": 0.8,
    };
    for (let i = 0; i < 45; i += 1) signs[`Aaa${String(i).padStart(2, "0")}`] = i + 1;
    const { opportunities } = keep([], [stock("CAP.US", 0.5, { signs })]);
    const kept = opportunities[0].signs;
    assert.equal(kept["universe:PriceToEarningsCurrent"], 0.91);
    assert.equal(kept["sector:PriceToEarningsCurrent"], 0.8);
    assert.ok(Object.keys(kept).length <= 40);
  });

  it("fills an open spot with a thesis and gap clause", () => {
    const { opportunities } = keep([], [stock("AAA.US", 0.5)]);
    assert.equal(opportunities.length, 1);
    assert.equal(opportunities[0].score, 0);
    assert.match(opportunities[0].reason, /^Thesis: DCF HIGH \+60%.*Filled an open spot\./);
  });

  it("never gives a closed seat away without a duel, even to a stronger open name", () => {
    const board = ["BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US"].map((s) =>
      stock(s, 0.5)
    );
    const closed = stock("AAA.AU", 0.95);
    const incoming = stock("NEW.US", 0.99);
    incoming.signs.ValuationDCF_Upside = 4;
    incoming.upsidePct = 4;
    const { opportunities, dropped, benched } = keep([...board, closed], [incoming]);
    assert.equal(
      opportunities.some((row) => row.symbol === "NEW.US"),
      false
    );
    assert.ok(opportunities.some((row) => row.symbol === "AAA.AU"));
    assert.deepEqual(dropped, []);
    assert.deepEqual(
      benched.map((row) => row.symbol),
      ["NEW.US"]
    );
  });

  it("does not bump a stronger closed seat for a weaker open name", () => {
    const board = ["BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US"].map((s) =>
      stock(s, 0.5)
    );
    const closed = stock("AAA.AU", 0.95);
    closed.signs.ValuationDCF_Upside = 4;
    closed.upsidePct = 4;
    const { opportunities, dropped } = keep([...board, closed], [stock("NEW.US", 0.1)]);
    assert.equal(
      opportunities.some((row) => row.symbol === "NEW.US"),
      false
    );
    assert.equal(
      opportunities.some((row) => row.symbol === "AAA.AU"),
      true
    );
    assert.deepEqual(dropped, []);
  });

  it("does not drop a stale seat for its age", () => {
    const board = ["BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US"].map((s) =>
      stock(s, 0.5)
    );
    const stale = stock("AAA.US", 0.95, {
      metricsAsOf: "2026-11-01T00:00:00.000Z",
    });
    const incoming = stock("NEW.US", 0.99);
    incoming.signs.ValuationDCF_Upside = 4;
    incoming.upsidePct = 4;
    const { opportunities, dropped } = keep([...board, stale], [incoming]);
    assert.ok(opportunities.some((row) => row.symbol === "AAA.US"));
    assert.deepEqual(dropped, []);
  });

  it("does not displace a full board on fewer than 12 shared rounds", () => {
    const board = ["A1.US", "A2.US", "A3.US", "A4.US", "A5.US", "A6.US", "A7.US", "A8.US"].map(
      (s) => stock(s, 0.5)
    );
    const { opportunities, dropped } = keep(board, [stock("NEW.US", 0.9)]);
    assert.equal(
      opportunities.some((row) => row.symbol === "NEW.US"),
      false
    );
    assert.deepEqual(dropped, []);
  });

  it("breaks a 12-round tie on stored FCF yield", () => {
    // EvToEbitdaCurrent is not a round (mixed stored direction), so seven extras make twelve.
    const extra = ["Aaa", "Bbb", "Ccc", "Ddd", "Eee", "Fff", "Ggg"];
    const withYield = (symbol, pct, fcf) => {
      const row = stock(symbol, pct);
      for (const id of extra) row.signs[`industry:${id}`] = pct;
      row.signs.FCFYieldCurrent = fcf;
      return row;
    };
    const board = ["A1.US", "A2.US", "A3.US", "A4.US", "A5.US", "A6.US", "A7.US", "A8.US"].map(
      (s) => withYield(s, 0.5, 0.01)
    );
    const { opportunities, dropped } = keep(board, [withYield("NEW.US", 0.5, 0.08)]);
    const seated = opportunities.find((row) => row.symbol === "NEW.US");
    assert.ok(seated);
    assert.equal(dropped.length, 1);
    assert.match(seated.reason, /on FCFYieldCurrent after 0-0 across 12 rounds/);
    assert.equal(seated.sharedRounds, 12);
  });

  it("refuses a stamped seat that fails the liquidity gate", () => {
    const thin = stock("5UM.F", 0.9, {
      liquidityStamped: true,
      averageDailyDollarVolume20Usd: 10_000,
      marketCapUsd: 50_000_000,
      priceUsd: 4,
    });
    const unknown = stock("CI9.F", 0.9, {
      liquidityStamped: true,
      averageDailyDollarVolume20Usd: null,
      marketCapUsd: 150_000_000,
      priceUsd: 8,
    });
    const expensive = stock("ZURN.SW", 0.9, {
      liquidityStamped: true,
      averageDailyDollarVolume20Usd: 80_000_000,
      marketCapUsd: 40_000_000_000,
      priceUsd: 2_000,
    });
    const { opportunities, dropped } = keep([], [thin, unknown, expensive], { seatUsd: 1_000 });
    assert.deepEqual(
      opportunities.map((row) => row.symbol),
      []
    );
    assert.deepEqual(
      dropped.map((row) => row.reason).sort(),
      ["EXCEEDS_LOT_BUDGET", "liquidity_exceeded", "liquidity_unknown"]
    );
  });

  it("keeps a full board when the stock duel is lost", () => {
    const board = ["A1.US", "A2.US", "A3.US", "A4.US", "A5.US", "A6.US", "A7.US", "A8.US"].map(
      (s) => stock(s, 0.8)
    );
    const { opportunities, dropped } = keep(board, [stock("NEW.US", 0.2)]);
    assert.equal(
      opportunities.some((row) => row.symbol === "NEW.US"),
      false
    );
    assert.deepEqual(dropped, []);
  });

  it("duels an ETF only against the weakest seat with its label", () => {
    const board = ["F1.US", "F2.US", "F3.US", "F4.US", "F5.US", "F6.US", "F7.US"].map((s) =>
      fund(s, "buyback", 0.5)
    );
    board.push(fund("F8.US", "dividend", 0.1));
    const { opportunities, dropped } = keep(board, [fund("NEW.US", "buyback", 0.9)]);
    const seated = opportunities.find((row) => row.symbol === "NEW.US");
    assert.ok(seated);
    assert.equal(dropped.length, 1);
    assert.notEqual(dropped[0].symbol, "F8.US");
    assert.match(seated.reason, /^NEW\.US beats weakest buyback seat F\d\.US \d+-0\. /);
  });

  it("skips an ETF with no seat of its label on a full board", () => {
    const board = ["F1.US", "F2.US", "F3.US", "F4.US", "F5.US", "F6.US", "F7.US", "F8.US"].map(
      (s) => fund(s, "buyback", 0.1)
    );
    const { opportunities } = keep(board, [fund("NEW.US", "dividend", 0.9)]);
    assert.equal(
      opportunities.some((row) => row.symbol === "NEW.US"),
      false
    );
  });
});

describe("caseToOpportunity", () => {
  it("reads findings into signs, skips context findings, and keeps the latest price stamp", () => {
    const row = caseToOpportunity({
      symbol: "aaa.us",
      status: "QUALIFIED",
      findings: {
        dcf: {
          value: 0.5,
          quality: "HIGH",
          sourceAsOf: "2026-11-10T00:00:00.000Z",
        },
        profile: { sector: "Technology", industry: "Software", value: 3 },
        PriceToEarningsCurrent: {
          value: 12,
          sourceAsOf: "2026-11-12T00:00:00.000Z",
        },
        peerRank: { value: 3 },
      },
    });
    assert.deepEqual(row.signs, {
      ValuationDCF_Upside: 0.5,
      PriceToEarningsCurrent: 12,
    });
    assert.equal(row.sector, "Technology");
    assert.equal(row.dcfQuality, "HIGH");
    assert.equal(row.oneLiner, "Qualified");
    assert.equal(row.priceObservedAt, "2026-11-12T00:00:00.000Z");
  });

  it("returns a rejection marker or null by status", () => {
    assert.deepEqual(caseToOpportunity({ symbol: "a", status: "error" }), {
      symbol: "A",
      status: "REJECTED",
    });
    assert.equal(caseToOpportunity({ symbol: "a", status: "CLOSED", signs: { X: 1 } }), null);
    assert.equal(caseToOpportunity({ symbol: "a", status: "OPEN" }), null);
  });
});

describe("seatCase", () => {
  it("leaves the slate unchanged before the deep dive", () => {
    const out = seatCase({ symbol: "A.US", status: "OPEN", signs: { X: 1 } }, [], []);
    assert.equal(out.changed, false);
    assert.equal(out.incoming, null);
  });

  it("ignores a rejection that is not seated and removes one that is", () => {
    const seated = stock("AAA.US", 0.5);
    const notListed = seatCase({ symbol: "BBB.US", status: "REJECTED" }, [seated], [], {
      mode: "close",
    });
    assert.equal(notListed.changed, false);
    const listed = seatCase({ symbol: "AAA.US", status: "REJECTED" }, [seated], [], {
      mode: "close",
      nowIso: OPEN.toISOString(),
    });
    assert.equal(listed.changed, true);
    assert.equal(listed.allowEmpty, true);
    assert.deepEqual(listed.opportunities, []);
  });
});
