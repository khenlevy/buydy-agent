import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDuelSummary, buildEtfLabelDuel, selectDuelOpponent } from "../../src/decisions/boardDuel.js";
import {
  caseToOpportunity,
  keepBestOpportunities,
  POOL_SIZE,
} from "../../src/journal/opportunitySlate.js";

const OPEN = new Date("2026-11-18T16:00:00.000Z");
const IDS = [
  "ValuationDCF_Upside",
  "ValuationLynch_Upside",
  "EvToEbitdaCurrent",
  "NetDebtToEBITDACurrent",
  "DebtToEquityCurrent",
  "PriceToEarningsCurrent",
];

function stock(symbol, score, pct) {
  const signs = {
    ValuationDCF_Upside: 0.6,
    CashROECurrent: 0.2,
    CfoToNetIncomeCurrent: 1,
    FCFConversionCurrent: 0.8,
  };
  for (const id of IDS) signs[`industry:${id}`] = pct;
  return {
    symbol,
    type: "stock",
    dcfQuality: "HIGH",
    sector: "Technology",
    industry: "Software",
    score,
    signs,
    cashQuality: {
      quality: "HIGH",
      cashRoe: 0.2,
      cfoToNetIncome: 1,
      fcfConversion: 0.8,
      reasonCode: null,
    },
    updatedAt: OPEN.toISOString(),
  };
}

const LOWER_IS_BETTER = new Set([
  "EvToEbitdaCurrent",
  "NetDebtToEBITDACurrent",
  "DebtToEquityCurrent",
  "PriceToEarningsCurrent",
]);

/** A stock whose favorable peer rank is `quality` on every duel metric (1 = best). */
function ranked(symbol, quality) {
  const row = stock(symbol, null, quality);
  for (const id of IDS) {
    row.signs[`industry:${id}`] = LOWER_IS_BETTER.has(id) ? 1 - quality : quality;
  }
  return row;
}

function fund(symbol, label, score, vector) {
  return {
    symbol,
    type: "etf",
    etfLabel: label,
    etfDuelVector: vector,
    score,
    signs: { SORTINO_RATIO: vector[2] },
    updatedAt: OPEN.toISOString(),
  };
}

describe("clock-blind seats", () => {
  const SIX = { now: OPEN, minSharedRounds: 5 };

  it("challenges the weakest seat, never a closed seat just because its exchange is closed", () => {
    const live = ["BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US"].map(
      (symbol) => ranked(symbol, 0.2)
    );
    assert.equal(live.length, POOL_SIZE - 1);
    const closed = ranked("AAA.AU", 0.4);
    closed.signs.ValuationDCF_Upside = 4;
    closed.upsidePct = 4;
    const incoming = ranked("NEW.US", 0.9);
    const kept = keepBestOpportunities([...live, closed], [incoming], OPEN.toISOString(), SIX);
    const symbols = kept.opportunities.map((row) => row.symbol);
    assert.ok(symbols.includes("NEW.US"));
    assert.ok(symbols.includes("AAA.AU"));
    assert.equal(symbols.length, POOL_SIZE);
    const seated = kept.opportunities.find((row) => row.symbol === "NEW.US");
    assert.doesNotMatch(seated.reason, /exchange is closed|older than 72h/);
    assert.ok(seated.compared.length > 0);
    const opponent = selectDuelOpponent(incoming, [...live, closed], OPEN);
    assert.notEqual(opponent.symbol, "AAA.AU");
  });

  it("keeps a stronger closed seat when the open challenger is weaker", () => {
    const live = ["BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US"].map(
      (symbol) => ranked(symbol, 0.5)
    );
    const closed = ranked("AAA.AU", 0.95);
    closed.signs.ValuationDCF_Upside = 4;
    closed.upsidePct = 4;
    const incoming = ranked("NEW.US", 0.2);
    const kept = keepBestOpportunities([...live, closed], [incoming], OPEN.toISOString(), SIX);
    const symbols = kept.opportunities.map((row) => row.symbol);
    assert.equal(symbols.includes("NEW.US"), false);
    assert.ok(symbols.includes("AAA.AU"));
    assert.ok(symbols.includes("BBB.US"));
    assert.equal(symbols.length, POOL_SIZE);
  });

  it("does not take a stale seat for being stale; a stronger name duels the weakest seat", () => {
    const fresh = ["BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US"].map(
      (symbol) => ranked(symbol, 0.5)
    );
    const stale = {
      ...ranked("OLD.US", 0.95),
      priceObservedAt: "2026-11-15T15:00:00.000Z",
    };
    stale.signs.ValuationDCF_Upside = 4;
    stale.upsidePct = 4;
    const incoming = ranked("NEW.US", 0.99);
    const kept = keepBestOpportunities([...fresh, stale], [incoming], OPEN.toISOString(), SIX);
    const symbols = kept.opportunities.map((row) => row.symbol);
    assert.ok(symbols.includes("NEW.US"));
    assert.ok(symbols.includes("OLD.US"));
    assert.equal(kept.dropped.length, 1);
    assert.notEqual(kept.dropped[0].symbol, "OLD.US");
  });

  it("does not seat a row that carries an old seat decision onto a full board without a duel", () => {
    const board = [
      "BBB.US",
      "CCC.US",
      "DDD.US",
      "EEE.US",
      "FFF.US",
      "GGG.US",
      "HHH.US",
      "III.US",
    ].map((symbol) => ranked(symbol, 0.6));
    const decided = {
      ...ranked("OLD.US", 0.1),
      score: 0.9,
      reason: "Seated.",
      compared: [],
    };
    const kept = keepBestOpportunities(board, [decided], OPEN.toISOString(), SIX);
    assert.equal(
      kept.opportunities.some((row) => row.symbol === "OLD.US"),
      false
    );
  });
});

describe("bank size and bench", () => {
  const SIX = { now: OPEN, minSharedRounds: 5 };
  const board = () =>
    ["BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US", "III.US"].map((symbol) =>
      ranked(symbol, 0.5)
    );

  it("seats a ninth name in an open spot when the bank has more seats", () => {
    const kept = keepBestOpportunities(board(), [ranked("NEW.US", 0.1)], OPEN.toISOString(), {
      ...SIX,
      seats: { stock: 24, etf: 12 },
    });
    assert.equal(kept.opportunities.length, 9);
    assert.deepEqual(kept.dropped, []);
  });

  it("benches the displaced seat", () => {
    const kept = keepBestOpportunities(board(), [ranked("NEW.US", 0.99)], OPEN.toISOString(), SIX);
    assert.equal(kept.dropped.length, 1);
    assert.equal(kept.benched.length, 1);
    assert.equal(kept.benched[0].symbol, kept.dropped[0].symbol);
    assert.match(kept.benched[0].reason, /^Displaced by NEW\.US\./);
    assert.ok(kept.benched[0].row.signs);
  });

  it("duels a comparable lower-half seat when the weakest seat shares too few rounds", () => {
    const seats = board();
    const other = { ...ranked("OIL.US", 0.5), sector: "Energy", industry: "Oil & Gas" };
    other.signs.ValuationDCF_Upside = 0.1;
    other.upsidePct = 0.1;
    seats[0] = other;
    const kept = keepBestOpportunities(seats, [ranked("NEW.US", 0.99)], OPEN.toISOString(), SIX);
    const symbols = kept.opportunities.map((row) => row.symbol);
    assert.ok(symbols.includes("NEW.US"));
    assert.ok(symbols.includes("OIL.US"), "a raw lead never displaces across groups");
    assert.equal(kept.dropped.length, 1);
    const seated = kept.opportunities.find((row) => row.symbol === "NEW.US");
    assert.ok(seated.compared.length >= 5);
  });

  it("benches a narrow duel loser and drops a clear loser", () => {
    const narrow = ranked("NEAR.US", 0.5);
    narrow.signs["industry:ValuationDCF_Upside"] = 0.4;
    const near = keepBestOpportunities(board(), [narrow], OPEN.toISOString(), SIX);
    assert.equal(
      near.opportunities.some((row) => row.symbol === "NEAR.US"),
      false
    );
    assert.deepEqual(
      near.benched.map((row) => row.symbol),
      ["NEAR.US"]
    );
    const far = keepBestOpportunities(board(), [ranked("FAR.US", 0.1)], OPEN.toISOString(), SIX);
    assert.deepEqual(far.benched, []);
  });

  it("strips a held symbol from the returned slate", () => {
    const board = ["AAA.US", "BBB.US", "CCC.US"].map((symbol) => stock(symbol, 0.2, 0.4));
    const kept = keepBestOpportunities(board, [], OPEN.toISOString(), {
      now: OPEN,
      heldSymbols: ["BBB.US"],
    });
    const symbols = kept.opportunities.map((row) => row.symbol);
    assert.deepEqual(symbols.sort(), ["AAA.US", "CCC.US"]);
    assert.equal(
      kept.dropped.some((row) => row.symbol === "BBB.US"),
      true
    );
  });

  it("copies metrics time and the newest price-linked source onto the slate row", () => {
    const row = caseToOpportunity({
      symbol: "NVDA.US",
      status: "QUALIFIED",
      dcfQuality: "HIGH",
      findings: {
        metricsAsOf: "2026-11-18T12:00:00.000Z",
        dcf: { value: 0.6, quality: "HIGH", sourceAsOf: "2026-11-17T12:00:00.000Z" },
        PriceToEarningsCurrent: { value: 20, sourceAsOf: "2026-11-18T10:00:00.000Z" },
        EBITDACurrent: { value: 5, sourceAsOf: "2026-11-01T00:00:00.000Z" },
        CashROECurrent: { value: 0.2 },
        CfoToNetIncomeCurrent: { value: 1 },
        FCFConversionCurrent: { value: 0.8 },
      },
    });
    assert.equal(row.metricsAsOf, "2026-11-18T12:00:00.000Z");
    assert.equal(row.priceObservedAt, "2026-11-18T10:00:00.000Z");
  });
});

describe("cumulative even-round tie-break", () => {
  it("does not replace a seat on six even gaps when fewer than 12 rounds are shared", () => {
    const board = ["AAA.US", "BBB.US", "CCC.US", "DDD.US", "EEE.US", "FFF.US", "GGG.US", "HHH.US"].map(
      (symbol, index) => stock(symbol, 0.1 + index * 0.01, 0.55)
    );
    assert.equal(board.length, POOL_SIZE);
    const incoming = stock("NEW.US", null, 0.68);
    const duel = buildDuelSummary(incoming, board[0]);
    assert.equal(duel.wins, 0);
    assert.equal(duel.losses, 0);
    assert.equal(duel.sharedRounds < 12, true);
    assert.equal(duel.tieBreakWon, false);
    assert.equal(duel.displacement, "INSUFFICIENT_SHARED_ROUNDS");
    const kept = keepBestOpportunities(board, [incoming], OPEN.toISOString(), { now: OPEN });
    const symbols = kept.opportunities.map((row) => row.symbol);
    assert.equal(symbols.includes("NEW.US"), false);
    assert.ok(symbols.includes("AAA.US"));
  });

  it("does not award the seat for three even gaps or a split decision", () => {
    const three = IDS.slice(0, 3);
    const signsFor = (pct, ids) => {
      const signs = {};
      for (const id of ids) signs[`sector:${id}`] = pct;
      return { symbol: "X.US", industry: "Software", signs };
    };
    const small = buildDuelSummary(signsFor(0.68, three), { ...signsFor(0.55, three), symbol: "Y.US" });
    assert.equal(small.wins, 0);
    assert.equal(small.losses, 0);
    assert.ok(small.cumulativeGap < 0.45);
    assert.equal(small.tieBreakWon, false);

    const winLoss = {
      symbol: "NEW.US",
      industry: "Other",
      signs: {
        "sector:ValuationDCF_Upside": 0.8,
        "sector:ValuationLynch_Upside": 0.3,
        "sector:EvToEbitdaCurrent": 0.6,
        "sector:NetDebtToEBITDACurrent": 0.6,
        "sector:DebtToEquityCurrent": 0.6,
        "sector:PriceToEarningsCurrent": 0.6,
      },
    };
    const seat = {
      symbol: "OLD.US",
      industry: "Metals",
      signs: Object.fromEntries(IDS.map((id) => [`sector:${id}`, 0.5])),
    };
    const split = buildDuelSummary(winLoss, seat);
    assert.equal(split.wins, 1);
    assert.equal(split.losses, 1);
    assert.equal(split.netScore, 0);
    assert.equal(split.tieBreakWon, false);
  });
});

describe("cross-sector percentile duel", () => {
  it("scores one sector round per shared metric and does not add a universe round", () => {
    const ids = ["CashROECurrent", "FCFYieldCurrent", "ROECurrent"];
    const left = { symbol: "TELIA1.HE", sector: "Communication Services", industry: "Telecom", signs: {} };
    const right = { symbol: "FME.F", sector: "Healthcare", industry: "Hospitals", signs: {} };
    for (const id of ids) {
      left.signs[`universe:${id}`] = 0.82;
      right.signs[`universe:${id}`] = 0.4;
      left.signs[`sector:${id}`] = 0.9;
      right.signs[`sector:${id}`] = 0.41;
    }
    const duel = buildDuelSummary(left, right);
    assert.equal(duel.wins, ids.length);
    assert.equal(duel.losses, 0);
    assert.equal(
      duel.metricBreakdown.filter((row) => row.level === "universe").length,
      0
    );
    assert.equal(
      duel.metricBreakdown.filter((row) => row.level === "sector").length,
      ids.length
    );
    assert.equal(duel.displacement, "INSUFFICIENT_SHARED_ROUNDS");
    assert.equal(
      duel.metricBreakdown.some((row) => row.metric === "ValuationDCF_Upside"),
      false
    );
  });
});

describe("stored rank direction", () => {
  const pair = (id, mine, theirs) =>
    buildDuelSummary(
      { symbol: "NOH1.F", sector: "Basic Materials", industry: "Aluminum", signs: { [`sector:${id}`]: mine } },
      { symbol: "0921.HK", sector: "Consumer Cyclical", industry: "Appliances", signs: { [`sector:${id}`]: theirs } }
    );

  it("REGRESSION: the lowest stored D/E rank wins (NOH1.F 0 vs 0921.HK 0.30 was scored a loss)", () => {
    const duel = pair("DebtToEquityCurrent", 0, 0.3037974683544304);
    assert.equal(duel.wins, 1);
    assert.equal(duel.losses, 0);
  });

  it("a higher stored P/E rank is the more expensive name and loses", () => {
    const duel = pair("PriceToEarningsCurrent", 1, 0.7272727272727273);
    assert.equal(duel.wins, 0);
    assert.equal(duel.losses, 1);
  });

  it("does not score a rank whose stored direction is mixed", () => {
    const duel = pair("EvToEbitdaCurrent", 0.9, 0.1);
    assert.equal(duel.metricBreakdown.some((row) => row.metric === "EvToEbitdaCurrent"), false);
  });
});

describe("buildEtfLabelDuel", () => {
  it("uses the 0.15 gap on the label vector and ignores stock DCF", () => {
    const base = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const even = buildEtfLabelDuel(
      fund("NEW.US", "buyback", null, [0.64, 0.5, 0.5, 0.5, 0.5, 0.5]),
      fund("OLD.US", "buyback", 0.1, base)
    );
    assert.equal(even.metricBreakdown[0].result, "EVEN_ROUND");
    assert.equal(even.netScore, 0);
    assert.equal(
      even.metricBreakdown.some((row) => row.metric === "ValuationDCF_Upside"),
      false
    );

    const win = buildEtfLabelDuel(
      fund("NEW.US", "buyback", null, [0.65, 0.5, 0.5, 0.5, 0.5, 0.5]),
      fund("OLD.US", "buyback", 0.1, base)
    );
    assert.equal(win.metricBreakdown[0].result, "win");
    assert.equal(win.netScore, 1);

    const other = buildEtfLabelDuel(
      fund("NEW.US", "buyback", null, [0.9, 0.9, 0.9, 0.9, 0.9, 0.9]),
      fund("DIV.US", "dividend", 0, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1])
    );
    assert.equal(other.sameLabel, false);
    assert.equal(other.netScore, 0);

    const board = [
      fund("OLD.US", "buyback", 0.1, base),
      fund("B2.US", "buyback", 0.4, base),
      fund("B3.US", "buyback", 0.4, base),
      fund("B4.US", "buyback", 0.4, base),
      fund("B5.US", "buyback", 0.4, base),
      fund("B6.US", "buyback", 0.4, base),
      fund("B7.US", "buyback", 0.4, base),
      fund("DIV.US", "dividend", 0, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1]),
    ];
    assert.equal(board.length, POOL_SIZE);
    const kept = keepBestOpportunities(
      board,
      [fund("NEW.US", "buyback", null, [0.65, 0.5, 0.5, 0.5, 0.5, 0.5])],
      OPEN.toISOString(),
      { now: OPEN }
    );
    const symbols = kept.opportunities.map((row) => row.symbol);
    assert.ok(symbols.includes("NEW.US"));
    assert.equal(symbols.includes("OLD.US"), false);
    assert.ok(symbols.includes("DIV.US"));
  });
});
